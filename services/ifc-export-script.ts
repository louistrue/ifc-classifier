// Python executed inside Pyodide by ifc-export-service.ts.
// String.raw keeps Python escapes intact.
export const PYTHON_IFC_EXPORT_SCRIPT = String.raw`
import datetime
import gc
import json
import re
import time
import traceback

import ifcopenshell
import ifcopenshell.guid

# IFC2X3 makes Source and Edition mandatory, so they need a value even when the
# user did not give one.
NOT_SPECIFIED = "Not specified"


class ExportError(Exception):
    def __init__(self, code, detail=""):
        super().__init__(detail)
        self.code = code
        self.detail = detail


def attribute_names(entity):
    return {entity.attribute_name(i) for i in range(len(entity))}


def get_or_create_owner_history(model):
    owner_history = model.by_type("IfcOwnerHistory")
    if owner_history:
        return owner_history[0]

    person = model.create_entity("IfcPerson", GivenName="Default", FamilyName="User")
    # The identifier is called Id in IFC2X3 and Identification from IFC4 on.
    id_attr = "Id" if model.schema == "IFC2X3" else "Identification"
    setattr(person, id_attr, "N/A")
    organization = model.create_entity("IfcOrganization",
                                       Name="Default Organization",
                                       Description="Organization for IFC Classifier")
    person_and_org = model.create_entity("IfcPersonAndOrganization",
                                         ThePerson=person,
                                         TheOrganization=organization)
    app_developer = model.create_entity("IfcOrganization", Name="IFC Classifier Tool Developer")
    application = model.create_entity("IfcApplication",
                                      ApplicationDeveloper=app_developer,
                                      Version="1.0",
                                      ApplicationFullName="IFC Classifier Tool",
                                      ApplicationIdentifier="ifc-classifier.app")
    return model.create_entity("IfcOwnerHistory",
                               OwningUser=person_and_org,
                               OwningApplication=application,
                               State="READWRITE",
                               ChangeAction="ADDED",
                               CreationDate=int(time.time()))


def parse_edition_date(value):
    if not value:
        return None
    try:
        return datetime.date.fromisoformat(value.strip())
    except ValueError:
        raise ExportError("INVALID_EDITION_DATE", value)


def get_or_create_classification(model, metadata):
    name = metadata.get("name") or "IFC Classifier"
    edition = metadata.get("edition") or None

    # Reuse a system of the same name, unless both sides state an edition and
    # the editions differ: those are different classification systems.
    system = None
    for candidate in model.by_type("IfcClassification"):
        if candidate.Name != name:
            continue
        known = candidate.Edition if candidate.Edition != NOT_SPECIFIED else None
        if known and edition and known != edition:
            continue
        system = candidate
        break
    if system is None:
        system = model.create_entity("IfcClassification", Name=name)

    # Validate before touching the file, also when an existing date is kept.
    date = parse_edition_date(metadata.get("editionDate"))
    is_2x3 = model.schema == "IFC2X3"

    values = {
        "Source": metadata.get("source"),
        "Edition": edition,
        "Description": metadata.get("description"),
        # Same meaning, renamed between IFC4 and IFC4X3.
        "Location": metadata.get("specification"),
        "Specification": metadata.get("specification"),
        "ReferenceTokens": metadata.get("referenceTokens"),
    }
    supported = attribute_names(system)
    for attr, value in values.items():
        if attr not in supported:
            continue
        current = getattr(system, attr)
        if value and (not current or current == NOT_SPECIFIED):
            setattr(system, attr, value)
        elif not current and is_2x3 and attr in ("Source", "Edition"):
            setattr(system, attr, NOT_SPECIFIED)

    if date and not system.EditionDate:
        # IFC2X3 wants an IfcCalendarDate entity, later schemas an ISO string.
        system.EditionDate = model.create_entity(
            "IfcCalendarDate",
            DayComponent=date.day,
            MonthComponent=date.month,
            YearComponent=date.year,
        ) if is_2x3 else date.isoformat()

    return system


def owning_classification(ref):
    # In IFC4+, ReferencedSource may point to a parent IfcClassificationReference
    # rather than directly to the IfcClassification.
    seen = {ref}
    source = getattr(ref, "ReferencedSource", None)
    while source is not None and source not in seen:
        if source.is_a("IfcClassification"):
            return source
        seen.add(source)
        source = getattr(source, "ReferencedSource", None)
    return None


def index_material_classification_rels(model):
    # IFC4 and IFC4X3 still allow IfcMaterialClassificationRelationship,
    # without a ClassifiedAs inverse on IfcMaterial, so index them once up front.
    by_material = {}
    for rel in model.by_type("IfcMaterialClassificationRelationship"):
        material = getattr(rel, "ClassifiedMaterial", None)
        if material is not None:
            by_material.setdefault(material, []).append(rel)
    return by_material


def is_classified_with(element, class_refs, mat_class_rels):
    if element.is_a("IfcMaterial"):
        ext_rels = (
            getattr(element, "HasExternalReferences", None)
            or getattr(element, "HasExternalReference", None)
            or ()
        )
        if any(
            rel.is_a("IfcExternalReferenceRelationship") and rel.RelatingReference in class_refs
            for rel in ext_rels
        ):
            return True
        return any(
            ref in class_refs
            for rel in mat_class_rels.get(element, ())
            for ref in (rel.MaterialClassifications or ())
        )
    return any(
        rel.is_a("IfcRelAssociatesClassification") and rel.RelatingClassification in class_refs
        for rel in getattr(element, "HasAssociations", None) or ()
    )


def swap_schema_identifier(path, old, new):
    with open(path, "rb") as f:
        data = f.read()
    pattern = rb"(FILE_SCHEMA\s*\(\s*\(\s*')" + re.escape(old.encode()) + rb"(')"
    data = re.sub(pattern, lambda m: m.group(1) + new.encode() + m.group(2), data, count=1)
    with open(path, "wb") as f:
        f.write(data)


def check_nothing_lost(log):
    # IfcOpenShell skips what its schema does not define and only logs it.
    # Writing the file back would then silently delete parts of the model.
    lost = []
    for line in log.splitlines():
        unknown = re.search(r"Entity with name '([^']+)' not found in schema", line)
        if unknown:
            lost.append(unknown.group(1))
            continue
        count = re.search(r"Expected (\d+) attribute values, found (\d+) for instance (#\d+)", line)
        if count and int(count.group(2)) > int(count.group(1)):
            lost.append(count.group(3))
    if lost:
        unique = list(dict.fromkeys(lost))
        more = " (+%d)" % (len(unique) - 5) if len(unique) > 5 else ""
        raise ExportError("SCHEMA_MISMATCH", ", ".join(unique[:5]) + more)


def add_classifications(model, metadata, classifications):
    # Resolve the elements first so nothing is written for a no-op export.
    resolved = {}
    for code, data in classifications.items():
        definitions = []
        materials = []
        for express_id in dict.fromkeys(int(e["expressID"]) for e in data.get("elements") or ()):
            try:
                entity = model.by_id(express_id)
            except RuntimeError:
                print(f"Warning: element #{express_id} not found in the IFC file")
                continue
            if entity.is_a("IfcObjectDefinition"):
                definitions.append(entity)
            elif entity.is_a("IfcMaterial"):
                materials.append(entity)
            else:
                print(f"Warning: element #{express_id} ({entity.is_a()}) cannot be classified")
        if definitions or materials:
            resolved[str(code)] = (data.get("name") or str(code), definitions, materials)
    if not resolved:
        raise ExportError("NO_ELEMENTS")

    system = get_or_create_classification(model, metadata)
    owner_history = None
    code_attr = "ItemReference" if model.schema == "IFC2X3" else "Identification"
    # Keep all references per code under this system in file order so existing
    # links to any duplicate or nested reference are respected, while new links
    # reuse the first reference in file order.
    references = {}
    for ref in model.by_type("IfcClassificationReference"):
        if owning_classification(ref) != system:
            continue
        ref_code = getattr(ref, code_attr, None)
        if ref_code is not None:
            references.setdefault(ref_code, []).append(ref)
    mat_class_rels = index_material_classification_rels(model)

    for code, (name, definitions, materials) in resolved.items():
        existing_refs = references.get(code)
        if existing_refs:
            class_ref = existing_refs[0]
            class_refs = set(existing_refs)
        else:
            class_ref = model.create_entity(
                "IfcClassificationReference",
                **{code_attr: code},
                Name=name,
                ReferencedSource=system,
            )
            references[code] = [class_ref]
            class_refs = {class_ref}

        new_definitions = [e for e in definitions if not is_classified_with(e, class_refs, mat_class_rels)]
        if new_definitions:
            if owner_history is None:
                owner_history = get_or_create_owner_history(model)
            model.create_entity(
                "IfcRelAssociatesClassification",
                GlobalId=ifcopenshell.guid.new(),
                OwnerHistory=owner_history,
                RelatedObjects=new_definitions,
                RelatingClassification=class_ref,
            )

        new_materials = [m for m in materials if not is_classified_with(m, class_refs, mat_class_rels)]
        if new_materials:
            if model.schema == "IFC2X3":
                for material in new_materials:
                    existing = mat_class_rels.get(material)
                    if existing:
                        # IfcMaterial.ClassifiedAs is SET [0:1] in IFC2X3, so append to the existing relation.
                        rel = existing[0]
                        rel.MaterialClassifications = [*(rel.MaterialClassifications or ()), class_ref]
                    else:
                        rel = model.create_entity(
                            "IfcMaterialClassificationRelationship",
                            MaterialClassifications=[class_ref],
                            ClassifiedMaterial=material,
                        )
                        mat_class_rels.setdefault(material, []).append(rel)
            else:
                model.create_entity(
                    "IfcExternalReferenceRelationship",
                    RelatingReference=class_ref,
                    RelatedResourceObjects=new_materials,
                )


def export_ifc(input_path, output_path, declared_schema, parse_schema, payload_json):
    """Returns a JSON object: {} on success, {"code", "detail"} on failure."""
    model = None
    try:
        payload = json.loads(payload_json)
        aliased = declared_schema.upper() != parse_schema
        if aliased:
            swap_schema_identifier(input_path, declared_schema, parse_schema)

        ifcopenshell.get_log()  # drop messages of earlier exports
        try:
            model = ifcopenshell.open(input_path)
        except Exception as e:
            raise ExportError("INVALID_FILE", str(e))
        check_nothing_lost(ifcopenshell.get_log())

        add_classifications(model, payload["meta"], payload["classifications"])
        model.write(output_path)
        if aliased:
            swap_schema_identifier(output_path, parse_schema, declared_schema)
        return json.dumps({})
    except ExportError as e:
        return json.dumps({"code": e.code, "detail": e.detail})
    except Exception as e:
        print(traceback.format_exc())
        return json.dumps({"code": "PROCESSING_FAILED", "detail": f"{type(e).__name__}: {e}"})
    finally:
        del model
        gc.collect()
`;

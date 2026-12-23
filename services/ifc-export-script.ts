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


def is_classified_with(element, class_ref):
    return any(
        rel.is_a("IfcRelAssociatesClassification") and rel.RelatingClassification == class_ref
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
        elements = []
        for express_id in dict.fromkeys(int(e["expressID"]) for e in data.get("elements") or ()):
            try:
                elements.append(model.by_id(express_id))
            except RuntimeError:
                print(f"Warning: element #{express_id} not found in the IFC file")
        if elements:
            resolved[str(code)] = (data.get("name") or str(code), elements)
    if not resolved:
        raise ExportError("NO_ELEMENTS")

    system = get_or_create_classification(model, metadata)
    owner_history = get_or_create_owner_history(model)
    code_attr = "ItemReference" if model.schema == "IFC2X3" else "Identification"
    references = {
        getattr(ref, code_attr): ref
        for ref in model.by_type("IfcClassificationReference")
        if ref.ReferencedSource == system
    }

    for code, (name, elements) in resolved.items():
        class_ref = references.get(code) or model.create_entity(
            "IfcClassificationReference",
            **{code_attr: code},
            Name=name,
            ReferencedSource=system,
        )
        new_elements = [e for e in elements if not is_classified_with(e, class_ref)]
        if new_elements:
            model.create_entity(
                "IfcRelAssociatesClassification",
                GlobalId=ifcopenshell.guid.new(),
                OwnerHistory=owner_history,
                RelatedObjects=new_elements,
                RelatingClassification=class_ref,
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

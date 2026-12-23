export interface ModelSource {
  name: string;
  url: string;
}

const REPOSITORY = "https://raw.githubusercontent.com/buildingSMART/Sample-Test-Files";
const CURRENT_FOLDER = `${REPOSITORY}/5030f652e85d3e679b392fcb38bfa3328d6d9f79/IFC%204.0.2.1%20(IFC%204%20ADD2%20TC1)/Simple-Scene/`;
// Folders earlier versions of demo_models.json pointed to. buildingSMART has
// since moved the files, but the addresses live on in saved settings.
const MOVED_FOLDERS = [
  `${REPOSITORY}/main/IFC%204.0.2.1%20(IFC%204)/PCERT-Sample-Scene/`,
  `${REPOSITORY}/main/IFC%204.3.2.0%20(IFC4X3_ADD2)/PCERT-Sample-Scene/`,
];
const DEMO_FILES = [
  "Building-Architecture.ifc",
  "Building-Hvac.ifc",
  "Building-Landscaping.ifc",
  "Building-Structural.ifc",
  "Infra-Bridge.ifc",
];

/** Points saved demo models at their current address and drops the duplicates that creates. */
export function updateSavedModels(saved: unknown): ModelSource[] {
  if (!Array.isArray(saved)) return [];
  const result: ModelSource[] = [];
  for (const model of saved as ModelSource[]) {
    const folder = MOVED_FOLDERS.find((f) => model.url?.startsWith(f));
    const file = folder && model.url.slice(folder.length);
    if (!file || !DEMO_FILES.includes(file)) {
      result.push(model);
      continue;
    }
    const url = CURRENT_FOLDER + file;
    const isDuplicate = (m: ModelSource) => m.name === model.name && m.url === url;
    if (!result.some(isDuplicate) && !saved.some(isDuplicate)) {
      result.push({ ...model, url });
    }
  }
  return result;
}

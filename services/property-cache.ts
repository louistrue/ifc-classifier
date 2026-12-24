import type { IfcParser } from "./ifc-parser-client";
import type { ParsedElementProperties } from "./ifc-properties";

/** Properties that were read before, or are being read at the moment. */
export class PropertyCache {
    private static models = new Map<number, Map<number, Promise<ParsedElementProperties>>>();

    static getProperties(parser: IfcParser, modelID: number, expressID: number): Promise<ParsedElementProperties> {
        let elements = this.models.get(modelID);
        if (!elements) this.models.set(modelID, (elements = new Map()));
        let properties = elements.get(expressID);
        if (!properties) {
            properties = parser.properties(modelID, expressID);
            elements.set(expressID, properties);
            properties.catch(() => {
                if (elements.get(expressID) === properties) elements.delete(expressID);
            });
        }
        return properties;
    }

    static clearCache(modelID?: number) {
        if (modelID === undefined) this.models.clear();
        else this.models.delete(modelID);
    }
}

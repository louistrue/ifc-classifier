import { IfcAPI } from "web-ifc";
import { createParser, serveParser, type Port } from "./ifc-parser";

serveParser(self as unknown as Port, createParser(new IfcAPI()));

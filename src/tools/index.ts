import type {Tool } from "../type.js";

import { readTool } from "./read.js";
import { bashTool } from "./bash.js";

export const tools: Tool[] = [readTool, bashTool];
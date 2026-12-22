import { readFile } from "fs/promises";
import { resolve } from "path";
import type { Tool } from "../type.js";

export const readTool: Tool = {
    name: "read",
    description: "Reads the content of a file and returns it as a string.",
    parameters: {
        type: "object",
        properties: {
            path: {
                type: "string",
                description: "The path to the file to read."
            }
        },  
        required: ["path"]
    },
    async execute(args) {
        return readFile(resolve(process.cwd(), String(args.path)), "utf8");
    },

}
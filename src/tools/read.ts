import { readFile } from "fs/promises";
import { basename, isAbsolute, relative, resolve } from "path";
import type { Tool } from "../type.js";

const MAX_CHARS = 50_000;

export const readTool: Tool = {
    name: "read",
    description:
        "Reads a text file from the current working directory and returns its contents. " +
        `Large files are truncated to ${MAX_CHARS} characters. Cannot read binary files, .env files, or files outside the working directory.`,
    parameters: {
        type: "object",
        properties: {
            path: {
                type: "string",
                description: "Path to the file, relative to the current working directory."
            }
        },
        required: ["path"]
    },
    async execute(args) {
        if (typeof args.path !== "string" || !args.path.trim()) {
            throw new Error('"path" is required and must be a non-empty string.');
        }

        const cwd = process.cwd();
        const full = resolve(cwd, args.path);

        const rel = relative(cwd, full);
        if (rel.startsWith("..") || isAbsolute(rel)) {
            throw new Error("Access denied: path is outside the working directory.");
        }
        if (basename(full).toLowerCase().startsWith(".env")) {
            throw new Error("Access denied: .env files may contain secrets.");
        }

        const buf = await readFile(full);
        if (buf.includes(0)) {
            throw new Error("Cannot read binary file.");
        }

        const text = buf.toString("utf8");
        if (text.length > MAX_CHARS) {
            return `${text.slice(0, MAX_CHARS)}\n\n[truncated: file is ${text.length} characters, showing the first ${MAX_CHARS}]`;
        }
        return text;
    },
};

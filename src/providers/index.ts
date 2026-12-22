import type { Provider } from "../type.js";
import { createAnthropic } from "./anthropic.js";
import { createOpenai } from "./openai-compat.js";


const providers: Record<string, () => Provider> = {
    anthropic: () => createAnthropic(),
    openai: () => createOpenai(
        process.env.OPENAI_NAME ?? "OpenAI",
        process.env.OPENAI_BASE_URL ?? "https://api.openai.com/v1",
        process.env.OPENAI_API_KEY ?? "",
        process.env.OPENAI_DEFAULT_MODEL ?? "gpt-4o",
        Number(process.env.OPENAI_MAX_TOKENS ?? 16384)
    ),
    groq: () => createOpenai(
        "Groq",
        process.env.GROQ_BASE_URL ?? "https://api.groq.com/openai/v1",
        process.env.GROQ_API_KEY ?? "",
        process.env.GROQ_DEFAULT_MODEL ?? "openai/gpt-oss-20b",
        Number(process.env.GROQ_MAX_TOKENS ?? 0)
    ),
};

export const providerNames = Object.keys(providers);

export function getProvider(name: string): Provider {
    const create = providers[name.toLowerCase()];
    if (!create) {
        throw new Error(`Provider "${name}" not found. Available: ${providerNames.join(", ")}`);
    }
    return create();
}

import Anthropic from "@anthropic-ai/sdk";
import type { Provider, StopReason } from "../type.js";


export function createAnthropic(): Provider {
    const apiKey = process.env.ANTHROPIC_API_KEY;
    if (!apiKey) throw new Error("ANTHROPIC_API_KEY is not set (add it to .env)");
    const client = new Anthropic({ apiKey });

    return {
        name: "Anthropic",
        defaultModel: "claude-sonnet-5-5",
        async *stream({ messages, model, system }) {
            // Anthropic takes system prompts as a top-level param, not as messages.
            const systemText = [system, ...messages.filter((m) => m.role === "system").map((m) => m.content)]
                .filter(Boolean)
                .join("\n\n");

            const chat = messages
                .filter((m) => m.role !== "system")
                .map((m) => ({
                    role: m.role as "user" | "assistant",
                    content: m.content
                }));

            const stream = client.messages.stream({
                model,
                max_tokens: 1024,
                ...(systemText ? { system: systemText } : {}),
                messages: chat
            });

            let text = "";
            for await (const event of stream) {
                if (event.type === "content_block_delta" && event.delta.type === "text_delta") {
                    text += event.delta.text;
                    yield { type: "text_delta", delta: event.delta.text };
                }
            }

            const finalMessage = await stream.finalMessage();
            const stopReason: StopReason =
                finalMessage.stop_reason === "max_tokens" ? "length"
                : finalMessage.stop_reason === "tool_use" ? "toolUse"
                : "stop";

            yield {
                type: "done",
                message: {
                    role: "assistant",
                    content: text,
                    usage: {
                        input: finalMessage.usage?.input_tokens ?? 0,
                        output: finalMessage.usage?.output_tokens ?? 0
                    },
                    stopReason
                }
            };
        }
    };
}

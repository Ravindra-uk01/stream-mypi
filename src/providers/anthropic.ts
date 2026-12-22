import Anthropic from "@anthropic-ai/sdk";
import type { ContentBlock, Message, Provider, StopReason } from "../type.js";

function toAnthropic(messages: Message[]): Anthropic.MessageParam[] {
    const out: Anthropic.MessageParam[] = [];

    for (const m of messages) {
        if (m.role === "user") {
            out.push({ role: "user", content: m.content });
        } else if (m.role === "assistant") {
            const blocks: Anthropic.ContentBlockParam[] = [];
            for (const b of m.content) {
                if (b.type === "text") {
                    // Anthropic rejects empty text blocks.
                    if (b.text) blocks.push({ type: "text", text: b.text });
                } else {
                    blocks.push({ type: "tool_use", id: b.id, name: b.name, input: b.arguments });
                }
            }
            if (blocks.length) out.push({ role: "assistant", content: blocks });
        } else {
            const result: Anthropic.ToolResultBlockParam = {
                type: "tool_result",
                tool_use_id: m.toolCallId,
                content: m.content,
                is_error: m.isError
            };
            // All tool results from one assistant turn go in a single user message.
            const last = out.at(-1);
            if (last && last.role === "user" && Array.isArray(last.content)
                && last.content.every((c) => c.type === "tool_result")) {
                last.content.push(result);
            } else {
                out.push({ role: "user", content: [result] });
            }
        }
    }
    return out;
}

export function createAnthropic(): Provider {
    const apiKey = process.env.ANTHROPIC_API_KEY;
    if (!apiKey) throw new Error("ANTHROPIC_API_KEY is not set (add it to .env)");
    const client = new Anthropic({ apiKey });

    return {
        name: "Anthropic",
        defaultModel: "claude-sonnet-5-5",
        async *stream({ messages, model, system, tools = [] }) {

            const stream = client.messages.stream({
                model,
                max_tokens: 100000,
                ...(system ? { system } : {}),
                messages: toAnthropic(messages),
                ...(tools.length
                    ? {
                        tools: tools.map((t) => ({
                            name: t.name,
                            description: t.description,
                            input_schema: t.parameters as Anthropic.Tool.InputSchema
                        }))
                    }
                    : {})
            });

            const content: ContentBlock[] = [];
            let json = "";
            for await (const event of stream) {
                if (event.type === "content_block_start") {
                    const b = event.content_block;
                    if (b.type === "text") {
                        content.push({ type: "text", text: "" });
                    } else if (b.type === "tool_use") {
                        content.push({ type: "toolCall", id: b.id, name: b.name, arguments: {} });
                        json = "";
                    }
                } else if (event.type === "content_block_delta") {
                    const block = content.at(-1);
                    if (event.delta.type === "text_delta" && block?.type === "text") {
                        block.text += event.delta.text;
                        yield { type: "text_delta", delta: event.delta.text };
                    } else if (event.delta.type === "input_json_delta") {
                        json += event.delta.partial_json;
                    }
                } else if (event.type === "content_block_stop") {
                    const block = content.at(-1);
                    if (block?.type === "toolCall") {
                        try {
                            block.arguments = json ? JSON.parse(json) : {};
                        } catch {
                            // Cut-off or malformed JSON (e.g. max_tokens hit mid-call).
                            block.arguments = {};
                        }
                    }
                }
            }

            const finalMessage = await stream.finalMessage();
            const stopReason: StopReason =
                finalMessage.stop_reason === "tool_use" ? "toolUse"
                : finalMessage.stop_reason === "max_tokens" ? "length"
                : "stop";

            yield {
                type: "done",
                message: {
                    role: "assistant",
                    content,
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

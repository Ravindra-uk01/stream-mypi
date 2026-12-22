import OpenAI from "openai";
import type { ContentBlock, Message, Provider, StopReason, TextBlock, ToolCallBlock } from "../type.js";

function toOpenAI(messages: Message[]): OpenAI.ChatCompletionMessageParam[] {
    return messages.map((m): OpenAI.ChatCompletionMessageParam => {
        if (m.role === "user") return { role: "user", content: m.content };

        if (m.role === "assistant") {
            const text = m.content
                .filter((b): b is TextBlock => b.type === "text")
                .map((b) => b.text)
                .join("");
            const calls = m.content.filter((b): b is ToolCallBlock => b.type === "toolCall");
            return {
                role: "assistant",
                content: text || null,
                // OpenAI wants the arguments as a JSON *string*
                ...(calls.length
                    ? {
                        tool_calls: calls.map((c) => ({
                            id: c.id,
                            type: "function" as const,
                            function: { name: c.name, arguments: JSON.stringify(c.arguments) },
                        }))
                    }
                    : {}),
            };
        }

        // toolResult -> its own message with role "tool"
        return { role: "tool", tool_call_id: m.toolCallId, content: m.content };
    });
}

type PartialCall = { id: string; name: string; args: string };

export function createOpenai(
    name: string,
    baseUrl: string,
    apiKey: string,
    defaultModel: string,
    maxTokens?: number
): Provider {
    if (!apiKey) throw new Error(`API key for ${name} is not set (add it to .env)`);

    const client = new OpenAI({
        baseURL: baseUrl,
        apiKey: apiKey
    });

    return {
        name,
        defaultModel,
        async *stream({ messages, model, system, tools = [] }) {

            const chat = toOpenAI(messages);
            const stream = await client.chat.completions.create({
                model,
                stream: true,
                // Upper limit on the reply length. Left out when not set, so the server's default applies.
                ...(maxTokens ? { max_completion_tokens: maxTokens } : {}),
                stream_options: { include_usage: true },
                messages: system ? [{ role: "system", content: system }, ...chat] : chat,
                ...(tools.length
                    ? {
                        tools: tools.map((t) => ({
                            type: "function" as const,
                            function: { name: t.name, description: t.description, parameters: t.parameters },
                        }))
                    }
                    : {}),
            });

            let text = "";
            let usage = { input: 0, output: 0 };
            let stopReason: StopReason = "stop";
            const calls: (PartialCall | undefined)[] = [];

            for await (const chunk of stream) {
                const choice = chunk.choices[0];

                if (choice?.delta?.content) {
                    text += choice.delta.content;
                    yield { type: "text_delta", delta: choice.delta.content };
                }

                for (const tc of choice?.delta?.tool_calls ?? []) {
                    // The first piece of a call brings id + name; later pieces only bring more arguments.
                    const call = (calls[tc.index] ??= {
                        id: tc.id ?? `call_${tc.index}`,
                        name: tc.function?.name ?? "",
                        args: ""
                    });
                    call.args += tc.function?.arguments ?? "";
                }

                if (choice?.finish_reason === "tool_calls") stopReason = "toolUse";
                else if (choice?.finish_reason === "length") stopReason = "length";

                if (chunk.usage) {
                    usage = {
                        input: chunk.usage.prompt_tokens ?? 0,
                        output: chunk.usage.completion_tokens ?? 0
                    };
                }
            }

            const content: ContentBlock[] = text ? [{ type: "text", text }] : [];
            for (const c of calls) {
                if (!c) continue;
                let args: Record<string, unknown> = {};
                try {
                    args = c.args ? JSON.parse(c.args) : {};
                } catch {
                    // Malformed arguments from the model; the tool will report the missing fields.
                }
                content.push({ type: "toolCall", id: c.id, name: c.name, arguments: args });
            }
            // A cut-off reply may hold half a tool call, so keep "length" and don't run it.
            if (stopReason !== "length" && content.some((b) => b.type === "toolCall")) stopReason = "toolUse";

            yield { type: "done", message: { role: "assistant", content, usage, stopReason } };
        }
    };
}

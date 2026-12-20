import Openai from "openai";
import type { Provider, StopReason } from "../type.js";


export function createOpenai(
    name: string,
    baseUrl: string,
    apiKey: string,
    defaultModel: string
): Provider {
    if (!apiKey) throw new Error(`API key for ${name} is not set (add it to .env)`);

    const client = new Openai({
        baseURL: baseUrl,
        apiKey: apiKey
    });

    return {
        name,
        defaultModel,
        async *stream({ messages, model, system }) {

            const chat: Openai.ChatCompletionMessageParam[] = messages.map((m) => ({
                role: m.role,
                content: m.content
            }));
            const stream = await client.chat.completions.create({
                model: model,
                stream: true,
                stream_options: { include_usage: true },
                messages: system ? [{ role: "system", content: system }, ...chat] : chat
            });

            let text = "";
            const usage = { input: 0, output: 0 };
            let stopReason: StopReason = "stop";

            for await (const chunk of stream) {
                const choice = chunk.choices[0];
                const delta = choice?.delta?.content ?? "";
                if (delta) {
                    text += delta;
                    yield { type: "text_delta", delta };
                }

                if (choice?.finish_reason === "length") {
                    stopReason = "length";
                } else if (choice?.finish_reason === "tool_calls") {
                    stopReason = "toolUse";
                }
                if (chunk.usage) {
                    usage.input = chunk.usage.prompt_tokens ?? 0;
                    usage.output = chunk.usage.completion_tokens ?? 0;
                }
            }

            yield {
                type: "done",
                message: {
                    role: "assistant",
                    content: text,
                    usage,
                    stopReason
                }
            };
        }
    };
}

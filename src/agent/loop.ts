import type { AssistantMessage, Message, Provider, Tool, ToolCallBlock } from "../type.js";


export type AgentEvent =
    | { type: "text_delta"; delta: string }
    | { type: "tool_start"; call: ToolCallBlock }
    | { type: "tool_end"; call: ToolCallBlock; result: string; isError: boolean }
    | { type: "turn_end"; message: AssistantMessage }
    | { type: "message"; message: Message };


export type AgentOptions = {
    provider: Provider;
    model: string;
    system?: string | undefined;
    tools?: Tool[] | undefined;
    messages: Message[];
    maxTurns?: number;
    onEvent?: (event: AgentEvent) => void;
};

export async function agentLoop(opts: AgentOptions): Promise<void> {
    const { provider, model, system, tools, messages, maxTurns = 200, onEvent } = opts;
    const push = (message: Message) => {
        messages.push(message);
        onEvent?.({ type: "message", message });
    };

    for (let turn = 0; turn < maxTurns; turn++) {
        let assistantMessage: AssistantMessage | undefined;
        for await (const event of provider.stream({ messages, model, system, tools })) {
            if (event.type === "text_delta") {
                onEvent?.({ type: "text_delta", delta: event.delta });
            } else {
                assistantMessage = event.message;
            }
        }

        if (!assistantMessage) {
            throw new Error("Assistant message was not received from the provider.");
        }
        push(assistantMessage);
        onEvent?.({ type: "turn_end", message: assistantMessage });

        // Only keep looping when the model asked for tools.
        if (assistantMessage.stopReason !== "toolUse") return;

        for (const call of assistantMessage.content) {
            if (call.type !== "toolCall") continue;
            onEvent?.({ type: "tool_start", call });
            let result: string;
            let isError = false;

            try {
                const tool = tools?.find((t) => t.name === call.name);
                if (!tool) throw new Error(`Tool ${call.name} not found`);
                result = await tool.execute(call.arguments);
            } catch (e) {
                isError = true;
                result = `Error: ${e instanceof Error ? e.message : String(e)}`;
            }
            onEvent?.({ type: "tool_end", call, result, isError });
            push({ role: "toolResult", toolCallId: call.id, toolName: call.name, content: result, isError });
        }
    }
    throw new Error(`Max turns (${maxTurns}) reached while the model was still calling tools.`);
}
 
import { config } from "dotenv";
import { fileURLToPath } from "url";
import { parseArgs } from "util";
import { getProvider, providerNames } from "./providers/index.js";
import type { Message, Provider } from "./type.js";
import { tools } from "./tools/index.js";
import { agentLoop } from "./agent/loop.js";

config({ path: fileURLToPath(new URL("../.env", import.meta.url)), quiet: true });

const { values } = parseArgs({
    options: {
        prompt: { type: "string", short: "p" },
        model: { type: "string", short: "m" },
        provider: { type: "string", default: "openai" }
    }
});

if (!values.prompt) {
    console.error(` NO prompt provided, mypi -p "prompt" --provider ${providerNames.join(" OR ")}`);
    process.exit(1);
}

let provider: Provider;
try {
    provider = getProvider(values.provider);
} catch (err) {
    console.error("Error:", err instanceof Error ? err.message : err);
    process.exit(1);
}
const model = values.model || provider.defaultModel;
const messages: Message[] = [{ role: "user", content: values.prompt }];

await agentLoop({ provider, model, tools, messages, 
onEvent: (event) => {
    if(event.type === "text_delta") {
        process.stdout.write(event.delta);
    }
    else if(event.type === "tool_start") {
        console.log(`\n\nTool ${event.call.name} started with arguments:`, event.call.arguments);
    }
    else if(event.type === "tool_end") {
        console.log(`\n\nTool ${event.call.name} ended with result:`, event.result, "Error:", event.isError);
    }
    else if(event.type === "turn_end") {
        const { usage, stopReason } = event.message;
        console.log(
            `\n\n  ${provider.name} ... ${model} ... in: ${usage?.input ?? 0} ... out: ${usage?.output ?? 0} ... ${stopReason}`,
        );
    }
}
 }).catch((err) => {
    console.error("Error:", err instanceof Error ? err.message : err);
    process.exit(1);
})

// async function callModel() {
//     for await (const event of provider.stream({ messages, model , tools })) {
//         if (event.type === "text_delta") {
//             process.stdout.write(event.delta);
//         } else {
//             const { usage, stopReason } = event.message;
//             console.log(
//                 `\n\n  ${provider.name} ... ${model} ... in: ${usage?.input ?? 0} ... out: ${usage?.output ?? 0} ... ${stopReason}`,
//             );
//             return event.message;
//         }
//     }
//     throw new Error("stream ended without a done event");
// }

// callModel().catch((err) => {
//     console.error("Error:", err instanceof Error ? err.message : err);
//     process.exitCode = 1;
// });

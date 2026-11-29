// سما بتكتب البوست عن طريق Claude API
import Anthropic from "@anthropic-ai/sdk";
import { z } from "zod";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { SYSTEM_PROMPT } from "./rules.js";

const PostSchema = z.object({
  post: z.string(),
  pillar: z.string(),
  self_check_passed: z.boolean(),
});

const client = new Anthropic();

export async function generatePost({ pillar, recentPosts, feedback }) {
  const recent = recentPosts.length
    ? recentPosts.map((p, i) => `(${i + 1}) ${p}`).join("\n\n")
    : "ما في بوستات سابقة.";

  let userText = `محور بوست اليوم: ${pillar.title}\n${pillar.brief}\n\nآخر بوستات الصفحة (لا تكرريها):\n${recent}\n\nاكتبي البوست، وبعدين راجعيه على كل الممنوعات. حطي self_check_passed = true بس إذا متأكدة إنه ما في ولا مخالفة.`;
  if (feedback) {
    userText += `\n\nالمحاولة السابقة انرفضت لهالأسباب: ${feedback}. اكتبي بوست جديد بدونها.`;
  }

  const response = await client.messages.parse({
    model: process.env.CLAUDE_MODEL || "claude-opus-5-5",
    max_tokens: 16000,
    output_config: { effort: "medium", format: zodOutputFormat(PostSchema) },
    system: SYSTEM_PROMPT,
    messages: [{ role: "user", content: userText }],
  });

  if (response.stop_reason === "refusal") {
    throw new Error("Claude رفض الطلب");
  }
  if (!response.parsed_output) {
    throw new Error(`ما رجع بوست مفهوم (stop_reason: ${response.stop_reason})`);
  }
  return response.parsed_output;
}

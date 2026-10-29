import { readFile, mkdir, writeFile } from "node:fs/promises"
import { loadEnv } from "vite"
const settings = Object.fromEntries(Object.entries(loadEnv("development", process.cwd(), "")).map(([key, value]) => [key.replace(/^\uFEFF/, ""), value]))
const base = (settings.COMETAPI_BASE_URL ?? settings.OPENAI_BASE_URL ?? "https://api.cometapi.com/v1").replace(/\/$/, "")
const key = settings.COMETAPI_API_KEY ?? settings.OPENAI_API_KEY
const model = process.env.PROBE_MODEL ?? "gpt-6-astra"
const directory = `outputs/neutral-review-${new Date().toISOString().replace(/[:.]/g, "-")}`
await mkdir(directory, { recursive: true })
const samples = [
  { name: "warrior", images: ["fe-face-lit", "fe-face-base", "fe-face-gray", "fe-face-side-lit"], labels: ["材质", "无光照颜色", "几何（无颜色/法线贴图）", "另一角度材质"] },
  { name: "demon", images: ["fc-face-lit", "fc-face-base", "fc-face-gray", "fc-face-side-base"], labels: ["材质", "无光照颜色", "几何（无颜色/法线贴图）", "另一角度无光照颜色"] },
  { name: "pair", images: ["82-female-lit", "82-female-base", "82-female-gray", "82-female-lit_no_normal", "82-female-gray_normal"], labels: ["材质", "无光照颜色", "几何（无颜色/法线贴图）", "关闭法线贴图的材质", "灰色保留法线贴图"] },
]
const instructions = "请像实际检查一个3D资产那样，自主观察这些截图并判断制作质量。资产可能正常，也可能有问题，不提供预设诊断。先看实际外观，再按需要比较同一机位的不同通道；不同通道本身的差异不是缺陷。说明你实际看到了什么、位置在哪里、这是否影响成品质量；无需确定技术根因才可以指出可见问题。不要为寻找问题而编造缺陷，也不要把有意的风格简化当作错误。用简洁中文回答：已确认的问题、尚不确定的问题、观察限制。"
console.log("OUTPUT", directory)
for (const sample of samples) {
  const content = [{ type: "input_text", text: instructions }]
  for (const [index, filename] of sample.images.entries()) {
    const bytes = await readFile(`outputs/independent-inspection/${filename}.jpg`)
    content.push({ type: "input_text", text: sample.labels[index] }, { type: "input_image", image_url: `data:image/jpeg;base64,${bytes.toString("base64")}`, detail: "high" })
  }
  const response = await fetch(`${base}/responses`, { method: "POST", headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" }, body: JSON.stringify({ model, input: [{ role: "user", content }], reasoning: { effort: "high" }, max_output_tokens: 9000 }), signal: AbortSignal.timeout(240000) })
  const payload = await response.json()
  await writeFile(`${directory}/${sample.name}.json`, JSON.stringify(payload))
  const messages = (payload.output ?? []).filter((item) => item.type === "message")
  const final = messages.filter((item) => item.phase === "final_answer")
  const text = (final.length ? final : messages).flatMap((item) => item.content ?? []).filter((item) => item.type === "output_text").map((item) => item.text).join("\n")
  await writeFile(`${directory}/${sample.name}.md`, text)
  console.log(sample.name, response.status, payload.status, text)
}

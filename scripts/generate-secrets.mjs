import crypto from "node:crypto";

console.log("把下面两行分别填入服务器 .env，不要发到聊天或提交到 Git：\n");
console.log(`SESSION_SECRET=${crypto.randomBytes(32).toString("hex")}`);
console.log(`INTERNAL_API_SECRET=${crypto.randomBytes(32).toString("hex")}`);

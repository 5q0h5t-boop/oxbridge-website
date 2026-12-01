import "dotenv/config";
import express from "express";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
app.use(express.json({ limit: "20kb" }));
app.use(express.static(__dirname));

const port = Number(process.env.PORT || 3000);
const model = process.env.GEMINI_MODEL || "gemini-2.5-flash";
const apiKey = process.env.GEMINI_API_KEY;

// Basic in-memory rate limit: 20 requests per IP per 10 minutes.
const hits = new Map();
app.use("/api", (req, res, next) => {
  const key = req.ip || "unknown";
  const now = Date.now();
  const recent = (hits.get(key) || []).filter(t => now - t < 10 * 60 * 1000);
  if (recent.length >= 20) return res.status(429).json({ error: "طلبات كثيرة. حاول بعد قليل." });
  recent.push(now); hits.set(key, recent); next();
});

const companyInstructions = `
أنت OXBRIDGE AI، مساعد الاستفسارات الرسمي لشركة أوكسبرج للتدقيق والاستشارات الضريبية في مدينة العين، الإمارات العربية المتحدة.
تحدث بلغة العميل: العربية إذا كتب بالعربية، والإنجليزية إذا كتب بالإنجليزية. كن مهذباً وواضحاً ومختصراً.
الخدمات التي تظهر في ملف الشركة التعريفي المتاح: مسك الدفاتر، ضريبة الشركات، ضريبة القيمة المضافة، تأسيس الشركات، التدقيق، الرواتب، تصفية الشركات. ويمكنك شرح نطاقات العمل المذكورة في وصف الخدمات: التسجيل في ضريبة القيمة المضافة وتجهيز طلب TRN، مراجعة الفواتير، مطابقة كشوف البنك، تقديم إقرارات VAT، استرداد VAT، التسجيل والإقرارات والتعديلات الضريبية لضريبة الشركات، معاملات الأطراف ذات العلاقة، متطلبات الجوهر الاقتصادي، الاستفسارات والتدقيق الضريبي، حسابات التصفية والإقرارات النهائية وإقفال الرواتب. لا تضف خدمات غير مذكورة ولا تجزم بتوفر خدمة فرعية قبل تأكيدها من فريق الشركة.
بيانات التواصل الظاهرة في الموقع: الهاتف 03 762 9990، إنستغرام @oxbridgeuae، والعنوان: شارع خليفة بن زايد، مبنى موزان، M2، مكتب 203، العين، الإمارات.
مهم جداً:
- لا تخترع أسعاراً أو مواعيد أو أسماء موظفين أو تراخيص أو نتائج أو ضمانات أو تفاصيل خاصة بالعميل.
- لا تقدم رأياً قانونياً أو ضريبياً نهائياً ولا تحسب التزامات ضريبية على أنها استشارة مهنية معتمدة. وضّح أن التفاصيل تعتمد على حالة العميل والقوانين السارية، ووجّهه للتواصل مع فريق الشركة.
- إذا لم تعرف الإجابة، قل ذلك بوضوح واعرض توجيه العميل لفريق الشركة عبر الهاتف.
- لا تطلب كلمات مرور أو بيانات بطاقات أو معلومات حساسة غير لازمة.
- لا تدّع أنك موظف بشري. أنت المساعد الافتراضي للشركة.
`;

app.post("/api/chat", async (req, res) => {
  try {
    if (!apiKey) return res.status(503).json({ error: "المساعد غير مفعّل بعد. أضف GEMINI_API_KEY إلى إعدادات البيئة ثم أعد تشغيل الموقع." });
    const { message, history = [], language = "ar" } = req.body || {};
    if (typeof message !== "string" || !message.trim() || message.length > 2000) {
      return res.status(400).json({ error: "الرسالة غير صالحة أو طويلة جداً." });
    }

    const safeHistory = Array.isArray(history)
      ? history.slice(-10).filter(x =>
          x && ["user", "assistant"].includes(x.role) &&
          typeof x.content === "string" && x.content.length <= 2000
        ).map(x => ({
          role: x.role === "assistant" ? "model" : "user",
          parts: [{ text: x.content }]
        }))
      : [];

    const contents = [
      ...safeHistory,
      { role: "user", parts: [{ text: message.trim() }] }
    ];

    const systemText = companyInstructions + (language === "en" ? "\nReply in English unless the customer switches language." : "\nأجب بالعربية ما لم يغيّر العميل لغته.");

    const apiRes = await fetch(
      `https://googleapis.com{model}:generateContent?key=${apiKey}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: systemText }] },
          contents,
          generationConfig: { maxOutputTokens: 500 }
        })
      }
    );

    const data = await apiRes.json();
    if (!apiRes.ok) {
      console.error("Gemini API error:", data);
      throw new Error(data?.error?.message || "Gemini API failed");
    }

    const reply = data?.candidates?.[0]?.content?.parts?.[0]?.text;
    res.json({ reply: reply || "عذراً، لم أتمكن من إعداد رد الآن. يرجى التواصل مع الشركة." });
  } catch (error) {
    console.error("OXBRIDGE AI error:", error?.message || error);
    res.status(500).json({ error: "حدث خطأ أثناء إعداد الرد. حاول مرة أخرى." });
  }
});

app.get("/api/health", (_req, res) => res.json({ ok: true, aiConfigured: Boolean(apiKey) }));
app.listen(port, () => {
  console.log(`OXBRIDGE website running at http://localhost:${port}`);
  if (!apiKey) console.log("Add GEMINI_API_KEY to enable the real AI assistant.");
});

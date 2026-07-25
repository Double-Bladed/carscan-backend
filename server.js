const express = require('express');
const cors = require('cors');
const fetch = (...args) => import('node-fetch').then(({default: f}) => f(...args));

const app = express();
const PORT = process.env.PORT || 3000;
const GROQ_API_KEY = process.env.GROQ_API_KEY;

if (!GROQ_API_KEY) {
  console.error('ERROR: GROQ_API_KEY environment variable is not set!');
  process.exit(1);
}

app.use(cors());
app.use(express.json({ limit: '20mb' }));

// Health check
app.get('/', (req, res) => {
  res.json({ status: 'CarScan AI backend is running' });
});

// --- Scan endpoint (image analysis) ---
app.post('/api/scan', async (req, res) => {
  const { imageBase64, mediaType, category } = req.body;
  if (!imageBase64 || !category) {
    return res.status(400).json({ error: 'Missing imageBase64 or category' });
  }

  const sys = `You are an automotive visual-diagnostic assistant inside the CarScan AI app. Examine the supplied vehicle photo (category: ${category}) and identify the single most likely visible problem. Be specific but conservative — never claim certainty. Respond with ONLY raw JSON (no markdown fences, no preamble) matching exactly this shape:
{"problem":"short title of the issue","confidenceScore":0-100 integer,"severity":"Low"|"Medium"|"High"|"Critical","explanation":"2-3 plain-language sentences a non-mechanic can understand","urgency":"Safe to drive"|"Drive with caution"|"Repair soon"|"Stop driving immediately","costLow":integer USD,"costHigh":integer USD,"partsEstimate":"short string e.g. $80-150","laborEstimate":"short string e.g. $60-120 (1hr)","difficulty":"Easy DIY"|"Moderate"|"Professional Recommended"|"Specialist Required","recommendedAction":"one sentence next step"}
If the photo shows no visible automotive issue, set severity to "Low", confidenceScore low, and explain that nothing conclusive is visible.`;

  try {
    const groqRes = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': 'Bearer ' + GROQ_API_KEY
      },
      body: JSON.stringify({
        model: 'qwen/qwen3.6-27b',
        max_tokens: 1000,
        messages: [
          { role: 'system', content: sys },
          { role: 'user', content: [
            { type: 'image_url', image_url: { url: 'data:' + (mediaType || 'image/jpeg') + ';base64,' + imageBase64 } },
            { type: 'text', text: 'Analyze this vehicle photo and return the JSON diagnosis as instructed.' }
          ]}
        ]
      })
    });

    const data = await groqRes.json();
    if (data.error) return res.status(500).json({ error: data.error.message });

    let text = (data.choices?.[0]?.message?.content || '').trim();
    // Strip out <think>...</think> reasoning block
    text = text.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
    text = text.replace(/^```json/i, '').replace(/^```/, '').replace(/```$/, '').trim();
    const result = JSON.parse(text);
    res.json(result);
  } catch (err) {
    console.error('Scan error:', err);
    res.status(500).json({ error: 'Analysis failed — please try again.' });
  }
});

// --- Chat endpoint (mechanic chat) ---
app.post('/api/chat', async (req, res) => {
  const { messages, systemPrompt } = req.body;
  if (!messages || !systemPrompt) {
    return res.status(400).json({ error: 'Missing messages or systemPrompt' });
  }

  try {
    const groqRes = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': 'Bearer ' + GROQ_API_KEY
      },
      body: JSON.stringify({
        model: 'qwen/qwen3.6-27b',
        max_tokens: 1000,
        messages: [
          { role: 'system', content: systemPrompt },
          ...messages
        ]
      })
    });

    const data = await groqRes.json();
    if (data.error) return res.status(500).json({ error: data.error.message });

    const rawReply = data.choices?.[0]?.message?.content?.trim() || "Sorry, I couldn't generate a response.";
    // Strip out <think>...</think> reasoning block that some models output
    const reply = rawReply.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
    res.json({ reply });
  } catch (err) {
    console.error('Chat error:', err);
    res.status(500).json({ error: "I'm having trouble responding right now." });
  }
});

app.listen(PORT, () => {
  console.log(`CarScan AI backend running on port ${PORT}`);
});

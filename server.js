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

app.get('/', (req, res) => {
  res.json({ status: 'CarScan AI backend is running' });
});

// Strip think tags just in case
function stripThink(text) {
  return text.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
}

// The only confirmed working vision + chat model on Groq right now
const MODEL = 'qwen/qwen3.6-27b';

app.post('/api/scan', async (req, res) => {
  const { imageBase64, mediaType, category } = req.body;
  if (!imageBase64 || !category) {
    return res.status(400).json({ error: 'Missing imageBase64 or category' });
  }

  const sizeBytes = (imageBase64.length * 3) / 4;
  if (sizeBytes > 19 * 1024 * 1024) {
    return res.status(400).json({ error: 'Image too large. Please use a smaller photo.' });
  }

  const sys = `You are an automotive visual-diagnostic assistant inside the CarScan AI app. Examine the supplied vehicle photo (category: ${category}) and identify the single most likely visible problem. Respond with ONLY raw JSON matching exactly this shape, no markdown, no thinking, no preamble:
{"problem":"short title","confidenceScore":integer 0-100,"severity":"Low"|"Medium"|"High"|"Critical","explanation":"2-3 plain sentences","urgency":"Safe to drive"|"Drive with caution"|"Repair soon"|"Stop driving immediately","costLow":integer,"costHigh":integer,"partsEstimate":"e.g. $80-150","laborEstimate":"e.g. $60-120","difficulty":"Easy DIY"|"Moderate"|"Professional Recommended"|"Specialist Required","recommendedAction":"one sentence"}`;

  try {
    const groqRes = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': 'Bearer ' + GROQ_API_KEY
      },
      body: JSON.stringify({
        model: MODEL,
        max_tokens: 1000,
        reasoning_effort: 'none',
        messages: [
          { role: 'system', content: sys },
          { role: 'user', content: [
            { type: 'image_url', image_url: { url: 'data:' + (mediaType || 'image/jpeg') + ';base64,' + imageBase64 } },
            { type: 'text', text: 'Analyze this vehicle photo. Return ONLY the JSON object, nothing else.' }
          ]}
        ]
      })
    });

    const data = await groqRes.json();
    if (data.error) {
      console.error('Groq scan error:', data.error);
      return res.status(500).json({ error: data.error.message });
    }

    let text = stripThink(data.choices?.[0]?.message?.content || '');
    text = text.replace(/^```json/i, '').replace(/^```/, '').replace(/```$/, '').trim();
    const result = JSON.parse(text);
    res.json(result);

  } catch (err) {
    console.error('Scan error:', err);
    res.status(500).json({ error: 'Analysis failed — please try again.' });
  }
});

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
        model: MODEL,
        max_tokens: 1000,
        reasoning_effort: 'none',
        messages: [
          { role: 'system', content: systemPrompt + ' Respond directly and concisely. Do not show any thinking process.' },
          ...messages
        ]
      })
    });

    const data = await groqRes.json();
    if (data.error) {
      console.error('Groq chat error:', data.error);
      return res.status(500).json({ error: data.error.message });
    }

    const rawReply = data.choices?.[0]?.message?.content?.trim() || "Sorry, I couldn't generate a response.";
    const reply = stripThink(rawReply);
    res.json({ reply });

  } catch (err) {
    console.error('Chat error:', err);
    res.status(500).json({ error: "I'm having trouble responding right now." });
  }
});

app.listen(PORT, () => {
  console.log(`CarScan AI backend running on port ${PORT}`);
});

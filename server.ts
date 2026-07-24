import express from "express";
import path from "path";
import { createServer as createViteServer } from "vite";
import { GoogleGenAI } from "@google/genai";
import { createClient } from "@supabase/supabase-js";
import dotenv from "dotenv";

dotenv.config();

// Server-side Supabase client used only to validate user access tokens.
const SUPABASE_URL = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL;
const SUPABASE_ANON_KEY = process.env.VITE_SUPABASE_ANON_KEY || process.env.SUPABASE_ANON_KEY;
const supabaseAuth =
  SUPABASE_URL && SUPABASE_ANON_KEY
    ? createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
        auth: { persistSession: false, autoRefreshToken: false },
      })
    : null;

// Per-user in-memory rate limiter (fixed window). Single-instance only; when the
// app is scaled to multiple instances behind a load balancer, move these counters
// to a shared store (e.g. Upstash Redis) so limits are enforced globally.
const RATE_LIMIT_MAX = 15;
const RATE_LIMIT_WINDOW_MS = 60_000;
const rateBuckets = new Map<string, { count: number; windowStart: number }>();

function checkRateLimit(userId: string): { allowed: boolean; retryAfter: number } {
  const now = Date.now();
  const bucket = rateBuckets.get(userId);
  if (!bucket || now - bucket.windowStart >= RATE_LIMIT_WINDOW_MS) {
    rateBuckets.set(userId, { count: 1, windowStart: now });
    return { allowed: true, retryAfter: 0 };
  }
  bucket.count += 1;
  if (bucket.count > RATE_LIMIT_MAX) {
    return {
      allowed: false,
      retryAfter: Math.ceil((bucket.windowStart + RATE_LIMIT_WINDOW_MS - now) / 1000),
    };
  }
  return { allowed: true, retryAfter: 0 };
}

async function startServer() {
  const app = express();
  const PORT = 3000;

  // Baseline security headers (non-breaking; edge/CSP hardening handled by Cloudflare).
  app.use((_req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("X-Frame-Options", "DENY");
    res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
    res.setHeader("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
    res.setHeader("X-DNS-Prefetch-Control", "off");
    next();
  });

  // Set up JSON body parser with a large limit for base64 images/documents
  app.use(express.json({ limit: "50mb" }));

  // API routes FIRST
  app.post("/api/generate", async (req, res) => {
    try {
      // --- Authentication: require a valid Supabase session token ---
      if (!supabaseAuth) {
        return res.status(500).json({ error: "Auth is not configured on the server." });
      }
      const authHeader = req.headers.authorization || "";
      const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7) : null;
      if (!token) {
        return res.status(401).json({ error: "Missing authentication token." });
      }
      const { data: userData, error: userErr } = await supabaseAuth.auth.getUser(token);
      if (userErr || !userData?.user) {
        return res.status(401).json({ error: "Invalid or expired session." });
      }

      // --- Per-user rate limiting ---
      const rl = checkRateLimit(userData.user.id);
      if (!rl.allowed) {
        res.setHeader("Retry-After", String(rl.retryAfter));
        return res.status(429).json({
          error: "Too many AI requests. Please wait a moment and try again.",
          retry_after: rl.retryAfter,
        });
      }

      const { model, contents, config } = req.body;
      const apiKey = process.env.GEMINI_API_KEY;

      if (!apiKey) {
        return res.status(500).json({ error: "GEMINI_API_KEY is not defined in the environment." });
      }

      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: {
          headers: {
            'User-Agent': 'aistudio-build',
          }
        }
      });

      const maxRetries = 6;
      let attempt = 0;
      let lastError: any = null;
      
      // Cascade of models to try in case of 503/high demand/429/quota limits
      const modelsCascade = [
        model || "gemini-3.5-flash",
        "gemini-3.1-flash-lite",
        "gemini-3.1-pro-preview",
        "gemini-2.5-flash",
        "gemini-1.5-flash",
        "gemini-1.5-pro"
      ];
      // Filter out duplicates to keep the sequence clean
      const uniqueModels = Array.from(new Set(modelsCascade));

      while (attempt < maxRetries) {
        // Pick model based on current attempt, cycling through the cascade if needed
        const chosenModel = uniqueModels[attempt % uniqueModels.length];
        try {
          console.log(`Gemini API: Attempt ${attempt + 1} using model ${chosenModel}...`);
          const response = await ai.models.generateContent({
            model: chosenModel,
            contents,
            config
          });
          return res.json({ text: response.text });
        } catch (error: any) {
          attempt++;
          lastError = error;
          console.warn(`Gemini API attempt ${attempt} failed with model ${chosenModel}:`, error.message || error);

          const errorStr = (error.message || "").toLowerCase();
          const isTransient = error.status === 503 || 
                             error.status === 429 ||
                             errorStr.includes("503") || 
                             errorStr.includes("429") || 
                             errorStr.includes("high demand") || 
                             errorStr.includes("unavailable") || 
                             errorStr.includes("overloaded") ||
                             errorStr.includes("rate limit") ||
                             errorStr.includes("quota") ||
                             errorStr.includes("exhausted") ||
                             errorStr.includes("resource_exhausted");
          
          if (isTransient && attempt < maxRetries) {
            // Exponential backoff: 1.5s, 3s, 6s... + jitter
            const delay = Math.pow(2, attempt) * 1000 + Math.random() * 500;
            console.log(`Rate limit or transient error encountered with ${chosenModel}. Retrying next model in cascade in ${Math.round(delay)}ms...`);
            await new Promise(resolve => setTimeout(resolve, delay));
          } else if (!isTransient) {
            // If it's a non-transient error (e.g., bad request, invalid prompt structure), don't waste retries
            console.log("Non-transient error encountered. Stopping retries.");
            break;
          }
        }
      }

      throw lastError || new Error("Failed to generate content after retries.");
    } catch (error: any) {
      console.error("Gemini API proxy error:", error);
      res.status(500).json({ error: error.message || "Failed to generate content." });
    }
  });

  // Vite middleware for development
  if (process.env.NODE_ENV !== "production") {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();

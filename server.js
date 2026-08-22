require("dotenv").config();
const express = require("express");
const path = require("path");
const cors = require("cors");

const scriptRoute = require("./src/routes/script");
const videoRoute = require("./src/routes/video");

const app = express();
app.use(cors());
app.use(express.json({ limit: "2mb" }));
app.use(express.static(path.join(__dirname, "public")));
app.use("/uploads", express.static(path.join(__dirname, "uploads")));

app.use("/api/script", scriptRoute);
app.use("/api/video", videoRoute);

app.get("/api/health", (_req, res) => {
  res.json({
    ok: true,
    scriptProvider: process.env.GEMINI_API_KEY ? "gemini (free)" : "placeholder",
    videoMode: "free (narrated product photos + optional Google Flow clips for the opening/closing)",
  });
});

const port = process.env.PORT || 3000;
app.listen(port, () => {
  console.log(`AdSpark running at http://localhost:${port}`);
});

import os
from pathlib import Path
from dotenv import load_dotenv

SERVICE_ROOT = Path(__file__).resolve().parent.parent
load_dotenv(SERVICE_ROOT / ".env")
load_dotenv(SERVICE_ROOT.parent / "backend" / ".env")

ARTIFACTS_DIR = SERVICE_ROOT / "artifacts"
ARTIFACTS_DIR.mkdir(parents=True, exist_ok=True)

DEFAULT_QUESTIONS_JSON = Path(
    os.getenv("QUESTIONS_JSON_PATH") or (SERVICE_ROOT.parent / "data" / "questions_web.json")
).resolve()

MONGODB_URI = os.getenv("MONGODB_URI", "").strip()
EMBEDDING_MODEL = os.getenv("EMBEDDING_MODEL", "all-MiniLM-L6-v2").strip()

LLM_PROVIDER = os.getenv("LLM_PROVIDER", "auto").strip().lower()
GROQ_API_KEY = os.getenv("GROQ_API_KEY", "").strip()
GROQ_MODEL = os.getenv("GROQ_MODEL", "llama-3.3-70b-versatile").strip()
OPENAI_API_KEY = os.getenv("OPENAI_API_KEY", "").strip()
OPENAI_MODEL = os.getenv("OPENAI_MODEL", "gpt-4o-mini").strip()
OLLAMA_BASE_URL = os.getenv("OLLAMA_BASE_URL", "").strip()
OLLAMA_MODEL = os.getenv("OLLAMA_MODEL", "llama3.2").strip()

SKIP_HF_MODEL = os.getenv("SKIP_HF_MODEL", "").strip() == "1"

APP_ENV = os.getenv("APP_ENV", os.getenv("NODE_ENV", "development")).strip().lower()
ML_SERVICE_API_KEY = os.getenv("ML_SERVICE_API_KEY", "").strip()
ML_RATE_LIMIT_PER_MIN = max(5, int(os.getenv("ML_RATE_LIMIT_PER_MIN", "60") or "60"))
ML_RETRAIN_LIMIT_PER_HOUR = max(1, int(os.getenv("ML_RETRAIN_LIMIT_PER_HOUR", "3") or "3"))
RAG_CORPUS_VERSION = "cs2027-v2"

"""A real backend on the isolated test databases, for the browser tests in frontend/e2e.

Only the language model, the speech service and the web search are replaced, by
frontend/e2e/services.mjs.
"""

import asyncio
from pathlib import Path

import uvicorn
from pydantic import SecretStr
from pymongo import MongoClient

from app.main import create_app
from tests.test_student_integration import phase3_settings, seed_graph

DATABASE = "careerpilot_browser"
PORT = 8011
MODELS_URL = "http://127.0.0.1:8012"


def main() -> None:
    asyncio.run(seed_graph())
    artifacts = Path(__file__).parents[2] / "artifacts" / "browser"
    settings = phase3_settings().model_copy(
        update={
            "mongodb_database": DATABASE,
            "resume_storage_root": artifacts / "resumes",
            "mail_folder": artifacts / "mail",
            "public_url": "http://127.0.0.1:5189",
            "interview_llm_url": MODELS_URL,
            "interview_speech_url": MODELS_URL,
            "tavily_url": MODELS_URL,
            "tavily_api_key": SecretStr("browser-test"),
            "groq_url": MODELS_URL,
            "groq_api_key": SecretStr("browser-test"),
        }
    )
    with MongoClient[dict[str, object]](settings.mongodb_uri.get_secret_value()) as client:
        client.drop_database(DATABASE)
    uvicorn.run(create_app(settings), host="127.0.0.1", port=PORT, log_level="warning")


if __name__ == "__main__":
    main()

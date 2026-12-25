"""A real backend on the isolated test databases, for the browser tests in frontend/e2e.

Only the language model and the speech service are replaced, by frontend/e2e/services.mjs.
"""

import asyncio
from pathlib import Path

import uvicorn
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
        }
    )
    with MongoClient[dict[str, object]](settings.mongodb_uri.get_secret_value()) as client:
        client.drop_database(DATABASE)
    uvicorn.run(create_app(settings), host="127.0.0.1", port=PORT, log_level="warning")


if __name__ == "__main__":
    main()

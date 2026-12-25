from gridfs import NoFile
from gridfs.asynchronous import AsyncGridFSBucket
from pymongo.errors import PyMongoError

from app.core.errors import ApplicationError
from app.infrastructure.mongodb import MongoDBAdapter


class GridFSResumeStorage:
    """Resume files in MongoDB, so every replica can read them and one backup covers all data."""

    def __init__(self, adapter: MongoDBAdapter) -> None:
        self.adapter = adapter

    def _bucket(self) -> AsyncGridFSBucket:
        return AsyncGridFSBucket(self.adapter.database(), bucket_name="resume_files")

    async def initialize(self) -> None:
        return  # The driver creates GridFS indexes on the first write.

    async def save(self, key: str, content: bytes) -> None:
        try:
            await self._bucket().upload_from_stream_with_id(key, key, content)
        except PyMongoError as exc:
            raise ApplicationError() from exc

    async def read(self, key: str) -> bytes:
        try:
            stream = await self._bucket().open_download_stream(key)
            return bytes(await stream.read())
        except NoFile as exc:
            raise FileNotFoundError(key) from exc
        except PyMongoError as exc:
            raise ApplicationError() from exc

    async def delete(self, key: str) -> None:
        try:
            await self._bucket().delete(key)
        except NoFile:
            return
        except PyMongoError as exc:
            raise ApplicationError() from exc

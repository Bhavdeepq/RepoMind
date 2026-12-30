from urllib.parse import urlsplit

from cryptography.fernet import Fernet
from pydantic import SecretStr, model_validator
from pydantic_settings import BaseSettings


class Settings(BaseSettings):
    database_url: SecretStr
    session_key: SecretStr
    app_origin: str = "http://localhost:3000"
    github_client_id: str = ""
    github_client_secret: SecretStr = SecretStr("")
    google_client_id: str = ""
    google_client_secret: SecretStr = SecretStr("")
    auth_limit: int = 30
    local_public_index: bool = False
    index_worker: bool = False

    @model_validator(mode="after")
    def validate_settings(self):
        origin = urlsplit(self.app_origin)
        if (
            not origin.hostname
            or origin.username
            or origin.password
            or origin.path
            or origin.query
            or origin.fragment
        ):
            raise ValueError("Expected a bare application origin")
        if origin.scheme != "https" and not (
            origin.scheme == "http" and origin.hostname in {"localhost", "127.0.0.1"}
        ):
            raise ValueError("HTTP only allowed on loopback")
        if bool(self.github_client_id) != bool(self.github_client_secret.get_secret_value()):
            raise ValueError("Configure both GitHub client settings or leave both empty")
        if bool(self.google_client_id) != bool(self.google_client_secret.get_secret_value()):
            raise ValueError("Configure both Google client settings or leave both empty")
        Fernet(self.session_key.get_secret_value())
        return self

    @property
    def secure(self):
        return self.app_origin.startswith("https://")

    @property
    def callback(self):
        return self.app_origin + "/api/v1/auth/github/callback"

    @property
    def google_callback(self):
        return self.app_origin + "/api/v1/auth/google/callback"

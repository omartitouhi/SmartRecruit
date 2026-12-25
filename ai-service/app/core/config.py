from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    service_name: str = "ai-service"
    server_port: int = 8000

    db_host: str = "localhost"
    db_port: int = 5432
    db_name: str = "ai_db"
    db_user: str = "ai_db"
    db_password: str = "smartrecruit"

    # "rules" : moteur à règles, réponse instantanée sans LLM (par défaut) ; "llm" : tâches confiées à OpenRouter.
    ai_engine: str = "rules"

    # Messages entre services (BE-OPS-13) ; sans hôte, tout passe par HTTP.
    rabbitmq_host: str | None = None
    tracing_otlp_url: str = ""  # adresse des traces (Jaeger), vide = traceId dans les logs seulement (BE-OPS-16)
    rabbitmq_username: str = "smartrecruit"
    rabbitmq_password: str = ""

    # LLM via OpenRouter (structuration CV, analyse d'offre, matching, recommandation, skill gap).
    # Sans clé, les endpoints qui en dépendent répondent 503.
    openrouter_api_key: str | None = None
    openrouter_model: str = "anthropic/claude-haiku-5.5"
    openrouter_base_url: str = "https://openrouter.ai/api/v1"
    llm_timeout_seconds: float = 9.0
    # Le scoring (AI-MATCH-04) doit répondre sous 15 s, latence du LLM comprise.
    matching_timeout_seconds: float = 14.0

    # Recherche par le sens dans les CV (AI-SEARCH-01), même clé ; modèle multilingue, vecteurs gardés dans ai_db.
    openrouter_embedding_model: str = "baai/bge-m3"

    # Copilote des recruteurs (AI-COPILOT-01) : il lit les données par les API de la plateforme, avec l'identité du recruteur.
    user_service_uri: str = "http://localhost:8082"
    job_service_uri: str = "http://localhost:8083"
    application_service_uri: str = "http://localhost:8084"
    copilot_timeout_seconds: float = 25.0

    @property
    def llm_ready(self) -> bool:
        return self.ai_engine == "llm" and bool(self.openrouter_api_key)

    # Simulation d'entretien en vidéo (AI-INT-03) : deux serveurs locaux, aucune donnée ne sort de la plateforme.
    # Vides = simulation écrite seulement. VLM : LFM3-VL-2B derrière l'API d'OpenAI (llama.cpp, vLLM…).
    vlm_base_url: str | None = None
    vlm_model: str = "LiquidAI/LFM3-VL-2B"
    vlm_timeout_seconds: float = 40.0
    # Transcription : serveur whisper.cpp (LFM3-VL n'accepte pas le son).
    stt_base_url: str | None = None
    stt_language: str = "fr"
    stt_timeout_seconds: float = 60.0

    # Lecture des CV en photo ou scannés (AI-CV-05), par Tesseract dans l'image du service.
    ocr_languages: str = "fra+eng"
    ocr_timeout_seconds: float = 40.0

    @property
    def database_url(self) -> str:
        return (
            # Pilote explicite : SQLAlchemy 2.1 choisit psycopg (v3) par défaut pour postgresql://, non installé.
            f"postgresql+psycopg2://{self.db_user}:{self.db_password}"
            f"@{self.db_host}:{self.db_port}/{self.db_name}"
        )


settings = Settings()

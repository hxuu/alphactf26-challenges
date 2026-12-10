import os
from langchain_groq import ChatGroq


def get_llm(api_key: str):
    key = (api_key or "").strip()
    if not key:
        raise ValueError("GROQ_API_KEY is not set. Please configure it in Settings.")
    return ChatGroq(
        model="openai/gpt-oss-20b",
        api_key=key,
        temperature=0,
        max_tokens=2048,
        timeout=120,
        max_retries=2,
    )

import pytest

from app.core.repeat_memory import is_simple_question, recall, remember


def test_a_repeated_simple_question_comes_back_from_memory():
    remember("thread-a", "Ola, tudo bem?", "answer", {"text": "Ola."}, requires_human_review=False)
    hit = recall("thread-a", "  ola,   tudo bem? ", "answer")
    assert hit is not None
    assert hit["text"] == "Ola."
    assert hit["from_memory"] is True


def test_law_payments_and_reviews_are_not_remembered():
    assert is_simple_question("Qual e a lei do visto?", "answer") is False
    assert is_simple_question("Quero um pagamento", "answer") is False
    assert is_simple_question("Ola", "extract") is False
    remember(
        "thread-b",
        "Ola",
        "answer",
        {"text": "Precisa de uma pessoa.", "citations": [{"title": "AIMA"}]},
        requires_human_review=True,
    )
    assert recall("thread-b", "Ola", "answer") is None


@pytest.mark.asyncio
async def test_a_repeat_on_another_replica_comes_from_redis(monkeypatch: pytest.MonkeyPatch) -> None:
    import app.core.repeat_memory as memory

    box: dict[str, str] = {}

    async def fake(command: list[str]):
        if command[0] == "SET":
            box[command[1]] = command[2]
            return "OK"
        if command[0] == "GET":
            return box.get(command[1])
        return None

    monkeypatch.setattr(memory, "redis_command", fake)
    thread = "tenant:t:case:c:thread:other-replica"
    await memory.remember_shared(thread, "Ola", "answer", {"text": "Ola."}, requires_human_review=False)
    memory._threads.pop(thread, None)
    hit = await memory.recall_shared(thread, "ola", "answer")
    assert hit is not None
    assert hit["text"] == "Ola."
    assert hit["from_memory"] is True
    before = len(box)
    await memory.remember_shared(thread, "Qual e a lei do visto?", "answer", {"text": "Nao."}, requires_human_review=False)
    assert len(box) == before

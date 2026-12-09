from app.core.answer_text import clip_answer_text, strip_cv_loading_narration


def test_strip_cv_loading_narration_keeps_the_useful_step() -> None:
    raw = (
        "Vou carregar o seu perfil para criar o currículo profissional ideal para a sua viagem e emigração.\n\n"
        "**Painel de Criação de Perfil**\n"
        "- **Perfil de Talento**: Carregando...\n"
        "- **Perfil de Usuário**: Carregando...\n"
        "- **Fase Atual**: Criação de Currículo Internacional\n\n"
        "Iniciando geração do modelo de currículo...\n\n"
        "Aqui está o modelo de Currículo Internacional recomendado (formato Europass)."
    )
    cleaned = strip_cv_loading_narration(raw)
    assert "Europass" in cleaned
    assert "Carregando" not in cleaned
    assert "Perfil de Talento" not in cleaned
    assert "Painel de Criação" not in cleaned
    assert "Vou carregar" not in cleaned


def test_clip_answer_text_keeps_short_answers() -> None:
    assert clip_answer_text("Olá.") == "Olá."

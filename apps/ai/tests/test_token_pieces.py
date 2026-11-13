from app.core.redis_stream import token_pieces


def test_token_pieces_keep_order_and_stop_at_the_cap():
    pieces = token_pieces("abcdefghijklmnopqrstuvwxyz", size=5, limit=3)
    assert pieces == ["abcde", "fghij", "klmno"]


def test_token_pieces_skip_empty():
    assert token_pieces("   ".strip()) == []

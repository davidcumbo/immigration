from app.adapters.pgvector_regulations import country_filter, uuid_list


def test_country_filter_rejects_a_filter_change() -> None:
    assert country_filter("PT") == "ilike.*PT*"
    assert country_filter("  Costa Rica ") == "ilike.*Costa Rica*"
    assert country_filter("PT,id.eq.1") is None
    assert country_filter("*,country.neq.PT") is None
    assert country_filter("") is None


def test_uuid_list_keeps_only_ids() -> None:
    good = "11111111-1111-4111-8111-111111111111"
    assert uuid_list([good, "not-an-id"]) == f"in.({good})"
    assert uuid_list(["not-an-id"]) is None

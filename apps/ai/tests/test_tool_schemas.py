"""Business tools must declare the arguments the edge executor requires.

`clean_tool_arguments` drops anything undeclared and the schemas carry
`additionalProperties: False`, so a missing declaration makes the tool
uncallable: the model can never send the id / dates the edge needs.
"""

from app.graphs.tool_schemas import KNOWN_ARGS, clean_tool_arguments, openai_function_schema


class _StubTool:
    def __init__(self, name: str) -> None:
        self.name = name
        self.description = f"Stub {name}."


# tool -> arguments the edge executor requires (worker/business/panfilo/tools.ts).
REQUIRED_BY_EDGE: dict[str, list[str]] = {
    "get_product": ["product_id"],
    "get_application": ["application_id"],
    "get_ads_campaign": ["account_id", "campaign_id"],
    "get_ads_report": ["account_id", "from", "to"],
    "search_emigration_regulations": ["jurisdiction", "query"],
}


def test_business_tools_declare_the_arguments_the_edge_requires() -> None:
    for name, required in REQUIRED_BY_EDGE.items():
        properties, declared_required = KNOWN_ARGS[name]
        assert set(required) <= set(properties), name
        assert set(required) <= set(declared_required), name


def test_business_tool_arguments_survive_cleaning() -> None:
    for name, required in REQUIRED_BY_EDGE.items():
        sent = {key: "x" for key in required}
        sent["invented_by_the_model"] = "drop me"
        cleaned = clean_tool_arguments(name, sent)
        assert cleaned == {key: "x" for key in required}, name


def test_business_tool_schemas_list_the_required_arguments() -> None:
    for name, required in REQUIRED_BY_EDGE.items():
        schema = openai_function_schema(_StubTool(name))
        params = schema["function"]["parameters"]
        assert params["additionalProperties"] is False
        assert set(required) <= set(params["required"]), name
        assert set(required) <= set(params["properties"]), name

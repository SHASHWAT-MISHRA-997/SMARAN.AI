"""Code wrapped in <![CDATA[...]]> is written without the wrapper. Gemini wraps
code in a tag that way, and every file SMARAN Code wrote began with
"<![CDATA[" - package.json was not JSON (found 2026-11-07)."""
from app.agent import loop


def test_cdata_is_unwrapped_and_the_code_kept_exactly():
    text = ('<tool_call name="write_file"><path>site/package.json</path>'
            '<content><![CDATA[{\n  "name": "site",\n  "x": "a < b && c"\n}\n]]></content></tool_call>')
    call = loop.parse_tool_call(text)
    assert call["arguments"]["path"] == "site/package.json"
    assert call["arguments"]["content"] == '{\n  "name": "site",\n  "x": "a < b && c"\n}'


def test_cdata_in_the_middle_of_real_text_is_left_alone():
    code = 'xml = "<![CDATA[raw]]>"  # a string in real code\nprint(xml)'
    call = loop.parse_tool_call('<tool_call name="write_file"><path>a.py</path><content>%s</content></tool_call>' % code)
    assert call["arguments"]["content"] == code


def test_indentation_survives_unwrapping():
    call = loop.parse_tool_call('<tool_call name="write_file"><path>a.py</path><content><![CDATA[\n'
                                'def f():\n    return 1\n]]></content></tool_call>')
    assert call["arguments"]["content"] == "def f():\n    return 1"

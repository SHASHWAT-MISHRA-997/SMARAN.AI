import asyncio
import json

import pytest
from fastapi import HTTPException


def test_retired_keys_are_removed_without_touching_retained_keys(tmp_path, monkeypatch):
    import app.main as main
    keys = tmp_path / 'keys.json'
    keys.write_text(json.dumps({'together': 'dummy-old', 'mistral': 'dummy-old',
                               'cerebras': 'dummy-old', 'cohere': 'dummy-kept'}))
    monkeypatch.setattr(main, '_CLOUD_KEYS_FILE', str(keys))
    for name in ('TOGETHER_API_KEY', 'MISTRAL_API_KEY', 'CEREBRAS_API_KEY'):
        monkeypatch.setenv(name, 'dummy-old')
    monkeypatch.delenv('COHERE_API_KEY', raising=False)
    main._load_persisted_cloud_keys()
    assert json.loads(keys.read_text()) == {'cohere': 'dummy-kept'}
    import os
    assert os.environ['COHERE_API_KEY'] == 'dummy-kept'
    for name in ('TOGETHER_API_KEY', 'MISTRAL_API_KEY', 'CEREBRAS_API_KEY'):
        assert name not in os.environ


@pytest.mark.parametrize('provider', ['together', 'mistral', 'cerebras'])
def test_retired_provider_model_requests_are_rejected_before_network(provider):
    import app.main as main
    from app.agent import models
    from app import site_builder
    assert provider not in main._CLOUD_PROVIDER_ENDPOINTS
    assert provider not in main._CLOUD_AUTO_PROVIDER_ORDER
    assert provider not in models.OPENAI_COMPATIBLE
    assert provider not in site_builder._ENDPOINTS
    with pytest.raises(HTTPException) as caught:
        asyncio.run(main._fetch_cloud_provider_models(provider, 'dummy'))
    assert caught.value.status_code == 400

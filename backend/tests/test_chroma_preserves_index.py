import pytest
from app.rag.chroma import ChromaManager

def test_model_dimension_mismatch_never_deletes_existing_documents():
    class Collection:
        def add(self,**kwargs):raise ValueError('embedding dimension mismatch')
    class Client:
        def get_or_create_collection(self,**kwargs):
            assert kwargs['embedding_function'] is None
            return Collection()
        def delete_collection(self,**kwargs):pytest.fail('Existing index must never be deleted on an add error')
    manager=ChromaManager.__new__(ChromaManager);manager.client=Client()
    with pytest.raises(ValueError,match='preserved'):
        manager.add_chunks(1,2,['chunk'],['private document'],[[1.,2.]])

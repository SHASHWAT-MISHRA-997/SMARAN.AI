from app.media_subject import design_words,photo_queries,relevant,shorter

def test_exact_product_id_and_brand_are_kept():
    assert relevant('Kawasaki H2R motorcycle at a race track','superbike Kawasaki H2R')
    assert not relevant('Kawasaki Ninja motorcycle','superbike Kawasaki H2R')
    assert not relevant('Honda H2R motorcycle','superbike Kawasaki H2R')
    assert 'Kawasaki H2R' in shorter('superbike Kawasaki H2R in showroom')

def test_location_fallback_does_not_change_the_subject():
    queries=shorter('vast solar farm in the Thar Desert')
    assert 'solar farm' in queries
    assert 'Thar Desert' not in queries
    assert relevant('Solar farm panels in a field','solar farm')
    assert not relevant('Cars in the Thar desert','solar farm')

def test_style_adjectives_do_not_displace_product_names():
    words=design_words('Create ultra realistic high quality attractive Kawasaki H2R motorcycle images')
    assert 'kawasaki' in words and 'h2r' in words
    queries=photo_queries('Motorcycle racing',topic='superbike Kawasaki H2R')
    assert queries and all('kawasaki' in query and 'h2r' in query for query in queries)

def test_last_resort_keeps_whole_topic_and_queries_stay_bounded():
    queries=photo_queries('An empty rooftop',topic='solar energy')
    assert queries[-1]=='solar energy'
    assert all('solar energy' in query for query in queries)
    assert len(queries)<=7
    assert photo_queries('hero image')==[]

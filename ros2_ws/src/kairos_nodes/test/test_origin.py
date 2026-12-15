import pytest

from kairos_nodes.origin import guard, is_app_origin


@pytest.mark.parametrize('origin', [
    'file://',  # the built KaiRos.app shows a file
    'http://localhost:5173',  # `make dev` shows Vite's dev server
    'http://localhost',
    'http://127.0.0.1:5173',
    'http://[::1]:5173',
])
def test_accepts_the_pages_of_the_app(origin):
    assert is_app_origin(origin)


@pytest.mark.parametrize('origin', [
    'https://example.com',
    'http://example.com',
    'http://example.com:9090',
    'http://localhost.example.com',
    'http://localhost.example.com:5173',
    'http://localhost:5173.example.com',
    'http://example.com/?http://localhost',
    'http://user@localhost:5173',
    'http://localhost@example.com',
    'https://localhost:5173',
    'null',  # a sandboxed frame of any page
    '',
    'file://example.com',
    'localhost',
    'http://localhost:port',
    'chrome-extension://abcdefghijklmnop',
])
def test_refuses_any_other_page(origin):
    assert not is_app_origin(origin)


def test_guard_makes_a_handler_check_where_the_page_comes_from():
    class Handler:

        def check_origin(self, origin):
            return True

    guard(Handler)

    assert Handler().check_origin('http://localhost:5173')
    assert not Handler().check_origin('https://example.com')

"""Security and cache policy for the public Fire Sight API."""

from starlette.datastructures import MutableHeaders
from starlette.requests import Request
from starlette.responses import PlainTextResponse
from starlette.types import ASGIApp, Message, Receive, Scope, Send


PUBLIC_LIST_ROUTES = {
    "/api/modes",
    "/api/premises",
    "/api/strategic/wards",
    "/api/strategic/wards.geojson",
    "/api/strategic/wards/{ward_id}/zones",
    "/api/zones",
    "/api/zones/top",
}


class ResponseHeadersMiddleware:
    def __init__(self, app: ASGIApp):
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        async def add_headers(message: Message) -> None:
            if message["type"] == "http.response.start":
                headers = MutableHeaders(scope=message)
                headers["X-Content-Type-Options"] = "nosniff"
                route = getattr(scope.get("route"), "path", None)
                if scope["method"] == "GET" and message["status"] == 200 and route in PUBLIC_LIST_ROUTES:
                    headers.setdefault("Cache-Control", "public, max-age=300")
                    # An absent or disallowed Origin still needs its own cache variant.
                    vary = [value.strip() for field in headers.getlist("Vary") for value in field.split(",") if value.strip()]
                    if not {"*", "origin"}.intersection(value.casefold() for value in vary):
                        headers["Vary"] = ", ".join([*vary, "Origin"])
                elif scope["path"].startswith("/api/"):
                    directives = headers.get("Cache-Control", "").casefold().split(",")
                    if "no-store" not in {directive.strip() for directive in directives}:
                        headers["Cache-Control"] = "no-store"
            await send(message)

        await self.app(scope, receive, add_headers)


async def unhandled_server_error(_request: Request, _error: Exception) -> PlainTextResponse:
    # Starlette's error middleware still logs the original exception via the server.
    return PlainTextResponse(
        "Internal Server Error",
        status_code=500,
        headers={"X-Content-Type-Options": "nosniff", "Cache-Control": "no-store"},
    )

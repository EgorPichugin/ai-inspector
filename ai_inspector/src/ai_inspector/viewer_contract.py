"""Commands understood by the IFC viewer and its server-side file resolver."""

from typing import Annotated, Literal

from pydantic import Field, model_validator

from .schemas import APIModel, Identifier


class IfcViewArguments(APIModel):
    mode: Literal["floor_plan", "storey_3d", "room_3d", "drawing", "highlight_windows"]
    drawing_name: Annotated[str, Field(min_length=1, max_length=200)] | None = None
    storey: Annotated[int, Field(ge=1, le=100)] | None = None
    room_id: Identifier | None = None

    installed_min_days_ago: Annotated[int, Field(ge=0)] | None = None
    installed_max_days_ago: Annotated[int, Field(ge=0)] | None = None
    inspection_status: Literal["inspected", "uninspected"] | None = None

    @model_validator(mode="after")
    def valid_target(self):
        window_filters = (self.installed_min_days_ago, self.installed_max_days_ago, self.inspection_status)
        if self.mode == "highlight_windows":
            if self.storey is not None or self.room_id is not None or self.drawing_name is not None:
                raise ValueError("Window highlights use the demo installation register")
            if self.installed_min_days_ago is not None and self.installed_max_days_ago is not None and self.installed_min_days_ago > self.installed_max_days_ago:
                raise ValueError("The minimum age must not exceed the maximum")
        elif any(value is not None for value in window_filters):
            raise ValueError("Window filters require highlight_windows mode")
        if self.mode in ("floor_plan", "storey_3d") and (self.storey is None or self.room_id is not None):
            raise ValueError("A floor view requires a storey number only")
        if self.mode == "room_3d" and (self.room_id is None or self.storey is not None):
            raise ValueError("A 3D room needs its IFC room code only")
        if self.mode == "drawing" and (self.storey is not None or self.room_id is not None):
            raise ValueError("Use the drawing name for a drawing request")
        return self

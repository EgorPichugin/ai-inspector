"""Build the four-storey IFC fixture for the Go2 room B01 demo."""

import argparse
import math
from pathlib import Path
from uuid import NAMESPACE_URL, uuid5

import ifcopenshell
import ifcopenshell.guid

from window_scene import DOORWAY_Y, PARTITION_X, WINDOW_CENTER_Z, WINDOW_WALL_Y, WINDOW_X


def write_project(path, window_shift):
    file = ifcopenshell.file(schema="IFC4")
    create = file.create_entity

    def entity(kind, key, **fields):
        guid = ifcopenshell.guid.compress(uuid5(NAMESPACE_URL, f"ai-inspector/demo/b01/{kind}/{key}").hex)
        return create(kind, GlobalId=guid, **fields)

    def axis(x, y, z):
        return create("IfcAxis2Placement3D", Location=create(
            "IfcCartesianPoint", Coordinates=(float(x), float(y), float(z))))

    def placement(parent, x=0, y=0, z=0):
        return create("IfcLocalPlacement", PlacementRelTo=parent, RelativePlacement=axis(x, y, z))

    context = create("IfcGeometricRepresentationContext", ContextType="Model",
                     CoordinateSpaceDimension=3, Precision=1e-6, WorldCoordinateSystem=axis(0, 0, 0))
    units = create("IfcUnitAssignment", Units=[create("IfcSIUnit", UnitType="LENGTHUNIT", Name="METRE")])
    project = entity("IfcProject", "project", Name="AI Inspector | Demo house",
                     RepresentationContexts=[context], UnitsInContext=units)
    site = entity("IfcSite", "site", Name="Demo site", ObjectPlacement=placement(None), CompositionType="ELEMENT")
    building = entity("IfcBuilding", "building", Name="Four-storey house",
                      ObjectPlacement=placement(site.ObjectPlacement), CompositionType="ELEMENT")

    def aggregate(parent, children):
        entity("IfcRelAggregates", parent.GlobalId, RelatingObject=parent, RelatedObjects=children)

    aggregate(project, [site])
    aggregate(site, [building])
    up = create("IfcDirection", DirectionRatios=(0., 0., 1.))
    profile_origin = create("IfcAxis2Placement2D", Location=create("IfcCartesianPoint", Coordinates=(0., 0.)))
    palette = {
        "brick": (.49, .25, .164, 0.), "brick_dark": (.37, .16, .103, 0.),
        "plaster": (.79, .73, .65, 0.), "charcoal": (.115, .135, .148, 0.),
        "metal": (.065, .088, .105, 0.), "glass": (.21, .38, .44, .32),
        "concrete": (.66, .64, .59, 0.), "linen": (.89, .84, .72, 0.),
        "stone": (.78, .77, .72, 0.), "slate textile": (.30, .39, .46, 0.),
        "sage upholstery": (.29, .43, .35, 0.), "saddle leather": (.61, .32, .17, 0.),
        "natural oak": (.66, .48, .31, 0.), "dark oak": (.32, .22, .15, 0.),
    }
    styles = {}
    for key, (r, g, b, alpha) in palette.items():
        shade = create("IfcSurfaceStyleShading", SurfaceColour=create(
            "IfcColourRgb", Name=key, Red=r, Green=g, Blue=b), Transparency=alpha)
        styles[key] = create("IfcSurfaceStyle", Name=key, Side="BOTH", Styles=[shade])

    def box_solid(low, high, finish):
        x0, y0, z0 = low
        x1, y1, z1 = high
        profile = create("IfcRectangleProfileDef", ProfileType="AREA", Position=profile_origin,
                         XDim=x1-x0, YDim=y1-y0)
        solid = create("IfcExtrudedAreaSolid", SweptArea=profile,
                       Position=axis((x0+x1)/2, (y0+y1)/2, z0),
                       ExtrudedDirection=up, Depth=z1-z0)
        if finish:
            create("IfcStyledItem", Item=solid, Styles=[styles[finish]], Name=finish)
        return solid

    def product(kind, name, place, boxes, finish=None, **fields):
        solids = [box_solid(low, high, finish) for low, high in boxes]
        shape = create("IfcShapeRepresentation", ContextOfItems=context, RepresentationIdentifier="Body",
                       RepresentationType="SweptSolid", Items=solids)
        return entity(kind, name, Name=name, ObjectPlacement=place,
                      Representation=create("IfcProductDefinitionShape", Representations=[shape]), **fields)

    def void(host, name, place, size, fill=None):
        opening = product("IfcOpeningElement", name, place, [size], PredefinedType="OPENING")
        entity("IfcRelVoidsElement", name, RelatingBuildingElement=host, RelatedOpeningElement=opening)
        if fill is not None:
            entity("IfcRelFillsElement", name, RelatingOpeningElement=opening, RelatedBuildingElement=fill)

    def swing_door(room, wall, x, hinge_y, direction):
        # Local X follows the closed leaf; local Y points into the room.
        place = placement(wall.ObjectPlacement, x, hinge_y)
        place.RelativePlacement.RefDirection = create("IfcDirection", DirectionRatios=(0., direction, 0.))
        boxes = [
            ((-.035,-.14,0.), (0.,.01,2.12)),
            ((.88,-.14,0.), (.915,.01,2.12)),
            ((0.,-.14,2.08), (.88,.01,2.12)),
            ((0.,0.,.009), (.04,.88,2.075)),
            ((-.045,.77,.99), (.085,.795,1.015)),
            ((-.045,.68,.99), (-.028,.795,1.015)),
            ((.068,.68,.99), (.085,.795,1.015)),
        ]
        return product("IfcDoor", f"D-{room.Name}-01", place, boxes, "natural oak",
                       OverallWidth=.95, OverallHeight=2.12, PredefinedType="DOOR",
                       OperationType="SINGLE_SWING_LEFT")

    def rounded_part(x, y, z, width, depth, radius, height, finish):
        points = []
        for dx, dy, start in ((1, 1, 0), (-1, 1, 90), (-1, -1, 180), (1, -1, 270)):
            for step in range(7):
                angle = math.radians(start + 15 * step)
                px = dx * (width / 2 - radius) + radius * math.cos(angle)
                py = dy * (depth / 2 - radius) + radius * math.sin(angle)
                points.append(create("IfcCartesianPoint", Coordinates=(px, py)))
        curve = create("IfcPolyline", Points=[*points, points[0]])
        profile = create("IfcArbitraryClosedProfileDef", ProfileType="AREA", OuterCurve=curve)
        solid = create("IfcExtrudedAreaSolid", SweptArea=profile, Position=axis(x, y, z),
                       ExtrudedDirection=up, Depth=height)
        create("IfcStyledItem", Item=solid, Styles=[styles[finish]], Name=finish)
        return solid

    def lounge_seat(width, cushions, fabric):
        parts = [rounded_part(0, 0, .12, width, .83, .085, .18, fabric)]
        for side in (-1, 1):
            parts.append(rounded_part(side * (width/2 - .075), 0, .30, .15, .80, .065, .30, fabric))
            for end in (-1, 1):
                parts.append(rounded_part(side * (width/2 - .15), end*.29, 0, .08, .08, .02, .12, "dark oak"))
        pitch = (width - .31) / cushions
        for i in range(cushions):
            x = (i - (cushions-1)/2) * pitch
            parts.append(rounded_part(x, -.10, .30, pitch-.012, .61, .074, .16, fabric))
            parts.append(rounded_part(x, .30, .30, pitch-.012, .21, .072, .53, fabric))
        return parts

    def furnish_room(room, layout):
        pieces = []

        def piece(name, kind, x, y, angle, solids):
            place = placement(room.ObjectPlacement, x, y)
            radians = math.radians(angle)
            place.RelativePlacement.RefDirection = create("IfcDirection", DirectionRatios=(
                math.cos(radians), math.sin(radians), 0.))
            shape = create("IfcShapeRepresentation", ContextOfItems=context,
                           RepresentationIdentifier="Body", RepresentationType="SweptSolid", Items=solids)
            label = f"{room.Name} · {name}"
            pieces.append(entity("IfcFurniture", label, Name=label, ObjectType=name if kind=="USERDEFINED" else None, ObjectPlacement=place, PredefinedType=kind,
                                 Representation=create("IfcProductDefinitionShape", Representations=[shape])))

        part = rounded_part

        def table(width, depth, height):
            return [part(0, 0, height-.05, width, depth, .045, .05, "natural oak"),
                    *[part(x, y, 0, .05, .05, .012, height-.05, "dark oak")
                      for x in (-(width/2-.09), width/2-.09) for y in (-(depth/2-.09), depth/2-.09)]]

        def chair():
            return [*table(.44,.45,.45),part(0,.19,.45,.44,.055,.022,.39,"natural oak"),
                    part(0,-.02,.45,.40,.36,.04,.035,"sage upholstery")]

        if layout == "kitchen":
            # The south counter and north dining nook leave a route between both openings.
            cabinets = [part(0,0,.10,2.36,.58,.02,.74,"natural oak"),
                        part(0,0,.04,2.22,.49,.01,.06,"dark oak"),
                        part(0,0,.84,2.40,.62,.018,.035,"stone")]
            for x in (-.9,-.3,.3,.9):
                cabinets.extend([part(x,.296,.12,.58,.024,.006,.69,"linen"),
                                 part(x,.32,.70,.18,.022,.007,.02,"metal")])
            cabinets.extend([part(-.64,0,.875,.52,.37,.03,.012,"metal"),
                             part(-.64,-.22,.875,.035,.035,.012,.25,"metal"),
                             part(-.64,-.15,1.10,.035,.16,.010,.025,"metal"),
                             part(.66,0,.875,.56,.43,.018,.012,"charcoal")])
            piece("Kitchen counter", "USERDEFINED",1.35,.34,0,cabinets)
            piece("Dining table","TABLE",1.38,3.54,0,table(1.24,.74,.75))
            for name,y,angle in (("North chair",4.13,0),("South chair",2.94,180)):
                piece(name,"CHAIR",1.38,y,angle,chair())
        elif layout == "bedroom":
            piece("Double bed","BED",8.91,2.94,0,[
                part(0,0,.08,1.57,2.05,.065,.24,"dark oak"),
                part(0,0,.32,1.52,2.00,.09,.23,"linen"),
                part(0,-.32,.55,1.55,1.32,.075,.075,"slate textile"),
                part(0,1.025,.10,1.64,.075,.03,.91,"natural oak"),
                *[part(x,.66,.55,.61,.41,.12,.11,"linen") for x in (-.38,.38)]])
            piece("Bedside table","TABLE",7.79,3.60,0,table(.46,.45,.53))
            piece("Wardrobe","USERDEFINED",9.13,.27,0,[
                part(0,0,.02,1.65,.50,.025,2.05,"natural oak"),
                *[part(x,.26,.08,.79,.022,.006,1.95,"linen") for x in (-.405,.405)],
                *[part(x,.285,.90,.024,.025,.006,.22,"metal") for x in (-.08,.08)]])
        elif layout == "study":
            piece("Writing desk","DESK",-2.74,.42,0,table(1.52,.70,.75))
            piece("Desk chair","CHAIR",-2.74,1.20,0,chair())
            shelves=[part(x,0,.06,.045,.34,.008,1.67,"natural oak") for x in (-.56,.56)]
            for shelf in range(5):
                z=.08+.40*shelf
                shelves.append(part(0,0,z,1.13,.34,.012,.04,"natural oak"))
                if shelf<4:
                    for n in range(4+shelf%2):
                        shelves.append(part(-.40+n*.082,-.006,z+.04,.075,.22,.005,
                                            .22+.03*((n+shelf)%3),("slate textile","linen","dark oak")[n%3]))
            piece("Bookcase","SHELF",-3.45,2.68,90,shelves)
        else:
            piece("Three-seat sofa", "SOFA", 6.02, 2.26, -90,
                         lounge_seat(2.05, 3, "sage upholstery"))
            piece("Lounge chair", "CHAIR", 3.69, 3.28, 57,
                          lounge_seat(.85, 1, "saddle leather"))
            piece("Oak coffee table", "TABLE", 4.90, 2.23, -90, [
                rounded_part(0, 0, .34, 1.04, .59, .26, .045, "natural oak"),
                *[rounded_part(x, 0, 0, .18, .36, .08, .34, "dark oak") for x in (-.28, .28)],
            ])
        entity("IfcRelContainedInSpatialStructure", f"{room.Name} furniture",
               RelatingStructure=room, RelatedElements=pieces)

    width, length, height = 6.55, WINDOW_WALL_Y, 2.74
    west, east = -3.85, 10.25
    facade = length + .21
    storeys = []
    for index in range(4):
        code = f"{index+1:02}"
        level = index * 2.86
        storey = entity("IfcBuildingStorey", code, Name=f"Level {code}", Elevation=level,
                        ObjectPlacement=placement(building.ObjectPlacement, z=level), CompositionType="ELEMENT")
        storeys.append(storey)
        level_place = placement(storey.ObjectPlacement)
        room_a = product("IfcSpace", f"A{code}", level_place,
                         [((0., 0., 0.), (PARTITION_X-.08, length, height))],
                         LongName="Kitchen and dining", CompositionType="ELEMENT", PredefinedType="INTERNAL")
        room_b_code = f"B{index}1"
        room_b = product("IfcSpace", room_b_code, level_place,
                         [((PARTITION_X+.08, 0., 0.), (width, length, height))],
                         LongName="Living Room",
                         CompositionType="ELEMENT", PredefinedType="INTERNAL")
        wings = []
        for room_code, title, left, right in (
            (f"B{index}2","Study",west+.20,-.14),
            (f"B{index}3","Bedroom",width+.14,east-.20),
        ):
            wings.append(product("IfcSpace",room_code,level_place,
                [((left,-.14,0.),(right,length-.15,height))],
                LongName=title,CompositionType="ELEMENT",PredefinedType="INTERNAL"))
        aggregate(storey, [room_a, room_b, *wings])
        for room, layout in ((room_a,"kitchen"), (room_b,"living"), (wings[0],"study"), (wings[1],"bedroom")):
            furnish_room(room, layout)
        walls = {}
        for side, low, high in (
            ("West", (-.14, 0., 0.), (0., length, height)),
            ("East", (width, 0., 0.), (width+.14, length, height)),
            ("South", (-.14, -.14, 0.), (width+.14, 0., height)),
            ("North", (-.14, length, 0.), (width+.14, length+.21, height)),
            ("Partition", (PARTITION_X-.08, 0., 0.), (PARTITION_X+.08, length, height)),
        ):
            walls[side] = product("IfcWall", f"{side} {code}", placement(storey.ObjectPlacement),
                                  [(low, high)], "plaster", PredefinedType="SOLIDWALL")
        void(walls["Partition"], f"Passage A{code}–{room_b_code}", placement(walls["Partition"].ObjectPlacement),
             ((PARTITION_X-.09, DOORWAY_Y-.68, -.01), (PARTITION_X+.09, DOORWAY_Y+.68, 2.15)))
        interior_doors = []
        # Keep the B01 sitting area clear of the east doorway.
        for side, wing, inner, x0, y0 in (("West",wings[0],room_a,-.14,1.65),
                                          ("East",wings[1],room_b,width,.15)):
            wall = walls[side]
            opening_name = f"Passage {inner.Name}–{wing.Name}"
            door = None
            if index == 0:
                west_side = side == "West"
                door = swing_door(wing, wall, x0 if west_side else x0+.14,
                                  y0+.035 if west_side else y0+.915, 1. if west_side else -1.)
                interior_doors.append(door)
            void(wall, opening_name, placement(wall.ObjectPlacement),
                 ((x0-.01,y0,-.01),(x0+.15,y0+.95,2.12)), door)
            entity("IfcRelSpaceBoundary",f"{wing.Name}-shared-wall",RelatingSpace=wing,
                   RelatedBuildingElement=wall,PhysicalOrVirtualBoundary="PHYSICAL",
                   InternalOrExternalBoundary="INTERNAL")
        window_id = f"W-{room_b_code}-01"
        x = WINDOW_X + (window_shift if index == 0 else 0)
        window_place = placement(storey.ObjectPlacement, x, length, WINDOW_CENTER_Z)
        frame = [((center-.026, .052, -.59), (center+.026, .148, .59))
                 for center in (-.884, 0., .884)]
        frame.extend([((-.858, .052, z-.026), (-.026, .148, z+.026)) for z in (-.546, .564)])
        frame.extend([((.026, .052, z-.026), (.858, .148, z+.026)) for z in (-.546, .564)])
        window = product("IfcWindow", window_id, window_place, frame, "metal", OverallWidth=1.82, OverallHeight=1.18,
                         PredefinedType="WINDOW")
        if index == 0:
            body = window.Representation.Representations[0]
            panes = [box_solid((left, .09, -.52), (right, .105, .538), "glass")
                     for left, right in ((-.858, -.026), (.026, .858))]
            body.Items = (*body.Items, *panes)
        void(walls["North"], f"Opening {window_id}", placement(walls["North"].ObjectPlacement,
             x, length, WINDOW_CENTER_Z), ((-.91, -.001, -.59), (.91, .211, .59)), window)
        slabs = [product("IfcSlab", f"Floor {code}", level_place,
                         [((west, -.36, -.12), (east, facade, 0.))], "concrete", PredefinedType="FLOOR")]
        for room, side in ((room_a,"West"),(room_b,"East")):
            for name, element in ([(label,walls[label]) for label in (side,"North","South","Partition")]
                                  + [("Floor",slabs[0])]):
                entity("IfcRelSpaceBoundary",f"{room.Name}-{name}",RelatingSpace=room,
                       RelatedBuildingElement=element,PhysicalOrVirtualBoundary="PHYSICAL",
                       InternalOrExternalBoundary="INTERNAL" if name in ("Floor","Partition","West","East") else "EXTERNAL")
        details = []

        def add(kind, name, boxes, finish, **fields):
            result = product(kind, f"{name} {code}", level_place, boxes, finish, **fields)
            details.append(result)
            return result

        for side, low, high, center in (
            ("West", west, -.14, -1.95), ("East", width+.14, east, 8.52),
        ):
            outer_x = low if side == "West" else high-.20
            front = add("IfcWall", f"{side} wing facade",
                        [((low, length-.15, 0.), (high, facade, height))],
                        "brick", PredefinedType="SOLIDWALL")
            add("IfcWall", f"{side} wing outside",
                [((outer_x, -.36, 0.), (outer_x+.20, length-.15, height)),
                 ((low, -.36, 0.), (high, -.14, height))], "brick_dark",
                PredefinedType="SOLIDWALL")
            entrance = index == 0 and side == "West"
            opening_bottom = .04 if entrance else .10 if index else .71
            pane_height = 2.23 - opening_bottom
            half = 1.06
            panel = [
                ((center-half, facade-.12, opening_bottom), (center+half, facade-.07, 2.23)),
            ]
            sash = add("IfcDoor" if entrance else "IfcWindow", f"{side} wing glazing", panel, "glass",
                       PredefinedType="DOOR" if entrance else "WINDOW",
                       OverallWidth=half*2, OverallHeight=pane_height)
            void(front, f"{side} wing opening {code}", placement(front.ObjectPlacement),
                 ((center-half-.002, length-.16, opening_bottom-.002),
                  (center+half+.002, facade+.002, 2.232)), sash)
            rails = [((x-.035, facade-.10, opening_bottom), (x+.035, facade-.022, 2.23))
                     for x in (center-half, center, center+half)]
            rails.extend([((center-half, facade-.10, z-.032), (center+half, facade-.022, z+.032))
                          for z in (opening_bottom, 2.23)])
            add("IfcPlate", f"{side} wing aluminum frame", rails, "metal")
            if entrance:
                add("IfcSlab", "Entry steps",
                    [((center-1.25, facade+.02, -.14), (center+1.25, facade+.82, -.035)),
                     ((center-1.25, facade+.02, -.035), (center+1.25, facade+.40, .04))],
                    "concrete", PredefinedType="LANDING")
                add("IfcSlab", "Entry canopy",
                    [((center-1.40, facade, 2.37), (center+1.40, facade+.80, 2.47))],
                    "charcoal", PredefinedType="LANDING")
            if index:
                x0, x1 = center-1.43, center+1.43
                edge = facade+1.12
                add("IfcSlab", f"{side} balcony slab",
                    [((x0, facade-.02, -.10), (x1, edge+.035, .05))],
                    "concrete", PredefinedType="LANDING")
                add("IfcRailing", f"{side} balcony glass",
                    [((x0, edge-.025, .15), (x1, edge, 1.03)),
                     ((x0, facade, .15), (x0+.025, edge, 1.03)),
                     ((x1-.025, facade, .15), (x1, edge, 1.03))], "glass",
                    PredefinedType="BALUSTRADE")
                add("IfcRailing", f"{side} balcony caps",
                    [((x0, edge-.03, 1.02), (x1, edge+.015, 1.065)),
                     ((x0, facade, 1.02), (x0+.045, edge, 1.065)),
                     ((x1-.045, facade, 1.02), (x1, edge, 1.065))], "metal",
                    PredefinedType="BALUSTRADE")

        # Exterior cladding stops outside the largest possible B01 aperture.
        for index_pier, (x0, x1) in enumerate(((.02, .92), (2.14, 3.43), (6.47, 7.05))):
            add("IfcCovering", f"Charcoal facade pier {index_pier+1}",
                [((x0, facade, story_z), (x1, facade+.27, story_z+.145))
                 for story_z in (n*.153 for n in range(18))],
                "charcoal", PredefinedType="CLADDING")
        add("IfcCovering", "Brick bay",
            [((.94, facade, z+.004), (2.13, facade+.055, z+.064))
             for z in (n*.068 for n in range(40))], "brick", PredefinedType="CLADDING")
        add("IfcBeam", "Concrete facade band",
            [((west, facade-.03, -.11), (east, facade+.18, .02))], "concrete")

        if index:
            add("IfcPlate", "B window glazing",
                [((WINDOW_X-.86, facade-.12, .84), (WINDOW_X+.86, facade-.105, 1.95))], "glass")
        else:
            # Reference zones from both sides of the doorway.
            passage = next(rel.RelatedOpeningElement for rel in walls["Partition"].HasOpenings)
            for room in (room_a, room_b):
                entity("IfcRelSpaceBoundary", f"{room.Name}-passage", RelatingSpace=room,
                       RelatedBuildingElement=passage, PhysicalOrVirtualBoundary="VIRTUAL",
                       InternalOrExternalBoundary="INTERNAL")
            add("IfcSlab", "Front walk",
                [((west-.5, facade, -.13), (east+.5, facade+2.0, -.045))], "concrete",
                PredefinedType="BASESLAB")
        if index == 3:
            add("IfcSlab", "Roof overhang",
                [((west-.25, -.61, height), (east+.25, facade+.30, height+.17))],
                "charcoal", PredefinedType="ROOF")
            add("IfcWall", "Roof parapet and chimney stacks",
                [((west-.10, facade+.04, height+.14), (east+.10, facade+.19, height+.47)),
                 ((.19, 2.86, height+.14), (.76, 3.53, height+1.20)),
                 ((5.12, 2.15, height+.14), (5.73, 2.78, height+1.00))],
                "charcoal", PredefinedType="PARAPET")
        entity("IfcRelContainedInSpatialStructure", code, RelatingStructure=storey,
               RelatedElements=[*walls.values(), *slabs, window, *interior_doors, *details])
        entity("IfcRelReferencedInSpatialStructure", code, RelatingStructure=room_b, RelatedElements=[window])
        if index == 0:
            protocol = create("IfcDocumentReference", Location="installation-protocol-B01.html",
                              Identification="M-018", Name="Demo window installation protocol")
            entity("IfcRelAssociatesDocument", "M-018", RelatedObjects=[window], RelatingDocument=protocol)
            if not window_shift:
                drawing = create("IfcDocumentReference", Location="A-101 First Floor Plan.pdf",
                                 Identification="A-101", Name="First Floor Plan")
                entity("IfcRelAssociatesDocument", "A-101", RelatedObjects=[storey], RelatingDocument=drawing)
    aggregate(building, storeys)
    file.write(str(path))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directory", type=Path)
    args = parser.parse_args()
    args.directory.mkdir(parents=True, exist_ok=True)
    for name, shift in (("house-v1.ifc", 0), ("house-v2.ifc", 1)):
        path = args.directory / name
        if path.exists():
            raise FileExistsError(path)
        write_project(path, shift)

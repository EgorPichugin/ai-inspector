"""First-floor construction site for the Unitree Go2 window mission."""

from io import BytesIO
from xml.etree import ElementTree as ET

import numpy as np
from PIL import Image


DOCK = (.65, .52)
PARTITION_X = 2.85
DOORWAY_Y = 1.22
WINDOW_X = 4.52
WINDOW_WALL_Y = 4.55
WINDOW_CENTER_Z = 1.38


def _values(values):
    return " ".join(f"{value:.8g}" for value in values)


def _concrete():
    random = np.random.default_rng(4)
    coarse = Image.fromarray(random.integers(0, 255, (24, 24), dtype=np.uint8))
    smooth = np.asarray(coarse.resize((512, 512), Image.Resampling.BICUBIC), dtype=float)
    variation = (smooth - 127.5) * .12 + random.normal(0, 2.2, smooth.shape)
    pixels = np.clip(np.array([151, 151, 145]) + variation[..., None], 0, 255).astype(np.uint8)
    buffer = BytesIO()
    Image.fromarray(pixels).save(buffer, format="PNG")
    return buffer.getvalue()


def build_room():
    room = ET.fromstring("""
        <mujoco model="Go2 window inspection">
          <compiler angle="radian"/>
          <statistic center="3.2 2.5 .9" extent="8"/>
          <visual>
            <global azimuth="145" elevation="-27"/>
            <headlight ambient=".38 .38 .38" diffuse=".35 .35 .35" specular=".05 .05 .05"/>
            <map znear=".01" zfar="12"/>
          </visual>
          <asset>
            <texture name="concrete" type="2d" file="go2-concrete.png"/>
            <material name="concrete" texture="concrete" texrepeat="3 3" texuniform="true" specular=".04"/>
            <material name="plaster" rgba=".80 .78 .73 1" specular=".04"/>
            <material name="reveal" rgba=".66 .64 .60 1" specular=".04"/>
            <material name="aluminum" rgba=".25 .28 .29 1" specular=".25"/>
          </asset>
          <default/>
          <worldbody/>
        </mujoco>
    """)
    world = room.find("worldbody")
    width, length, height = 6.55, WINDOW_WALL_Y, 2.74

    def box(name, position, half_size, *, material=None, color=None, cutaway=False, euler=None):
        geom = ET.SubElement(world, "geom", name=name, type="box", pos=_values(position),
                             size=_values(half_size))
        if material:
            geom.set("material", material)
        if color:
            geom.set("rgba", color)
        if cutaway:
            geom.set("group", "4")
        if euler:
            geom.set("euler", _values(euler))

    def cylinder(name, position, radius, half_height, color):
        ET.SubElement(world, "geom", name=name, type="cylinder", pos=_values(position),
                      size=_values((radius, half_height)), rgba=color)

    def wall(name, x0, x1, y0, y1, z0=0, z1=height, *, material="plaster", cutaway=False):
        box(name, ((x0+x1)/2, (y0+y1)/2, (z0+z1)/2),
            ((x1-x0)/2, (y1-y0)/2, (z1-z0)/2), material=material, cutaway=cutaway)

    # Baseline Level 01, in IFC metres. From west to east: B02, A01, B01, B03.
    west, east = -3.85, 10.25
    facade = length + .21
    wall("slab", west, east, -.36, facade, -.12, 0, material="concrete")
    wall("ceiling", west, east, -.36, facade, height, height+.12, cutaway=True)
    wall("south_wall", -.14, width+.14, -.14, 0, cutaway=True)

    def passage(name, x0, x1, near, far, head):
        wall(name+"_south", x0, x1, 0, near)
        wall(name+"_north", x0, x1, far, length)
        wall(name+"_lintel", x0, x1, near, far, head)

    passage("study_partition", -.14, 0, 1.65, 2.60, 2.12)
    passage("partition", PARTITION_X-.08, PARTITION_X+.08, DOORWAY_Y-.68, DOORWAY_Y+.68, 2.15)
    passage("bedroom_partition", width, width+.14, .15, 1.10, 2.12)
    # Hide this partition only for the overview camera behind it.
    for geom in world.findall("geom"):
        if geom.get("name", "").startswith("bedroom_partition_"):
            geom.set("group", "5")

    for wing, lo, hi, center, bottom in (
            ("study", west, -.14, -1.95, .04), ("bedroom", width+.14, east, 8.52, .71)):
        outer = lo if wing=="study" else hi-.20
        wall("east_wall" if wing=="bedroom" else "west_wall", outer, outer+.20, -.36, length-.15,
             cutaway=wing=="bedroom")
        wall(wing+"_south", lo, hi, -.36, -.14, cutaway=True)
        left, right = center-1.062, center+1.062
        wall(wing+"_facade_left", lo, left, length-.15, facade)
        wall(wing+"_facade_right", right, hi, length-.15, facade)
        wall(wing+"_facade_base", left, right, length-.15, facade, 0, bottom-.002)
        wall(wing+"_facade_head", left, right, length-.15, facade, 2.232)
        if wing=="bedroom":
            box("bedroom_glass",(center,facade-.095,(bottom+2.23)/2),
                (1.06,.025,(2.23-bottom)/2),color=".32 .49 .52 .36")
            for i,x in enumerate((center-1.06,center,center+1.06)):
                wall(f"bedroom_mullion_{i}",x-.035,x+.035,facade-.10,facade-.022,bottom,2.23,material="aluminum")
            for i,z in enumerate((bottom,2.23)):
                wall(f"bedroom_rail_{i}",center-1.06,center+1.06,facade-.10,facade-.022,z-.032,z+.032,material="aluminum")
    wall("entry_landing", -3.20,-.70,facade+.02,facade+.40,-.035,.04,material="concrete")
    wall("entry_step", -3.20,-.70,facade+.02,facade+.82,-.14,-.035,material="concrete")

    # The two glazed lights of W-B01-01 share the original inspection target.
    left, right = WINDOW_X-.91, WINDOW_X+.91
    sill, head = WINDOW_CENTER_Z-.59, WINDOW_CENTER_Z+.59
    for name, x0, x1, z0, z1 in (
        ("window_wall_left", -.14, left, 0, height),
        ("window_wall_right", right, width+.14, 0, height),
        ("window_wall_sill", left, right, 0, sill),
        ("window_wall_head", left, right, head, height),
    ):
        wall(name, x0, x1, length, length+.21, z0, z1)
    box("interior_sill", (WINDOW_X, length+.02, sill+.018), (.95, .23, .018), material="reveal")
    for index, x in enumerate((left+.026, WINDOW_X, right-.026)):
        box(f"window_vertical_{index}", (x, length+.10, WINDOW_CENTER_Z), (.026, .048, .59),
            material="aluminum")
    for index, z in enumerate((sill+.044, head-.026)):
        box(f"window_horizontal_{index}", (WINDOW_X, length+.10, z), (.91, .048, .026),
            material="aluminum")
    for i, (lo,hi) in enumerate(((-.858,-.026),(.026,.858))):
        box(f"b01_glass_{i}",(WINDOW_X+(lo+hi)/2,length+.0975,WINDOW_CENTER_Z+.009),
            ((hi-lo)/2,.0075,.529),color=".32 .49 .52 .36")
    box("courtyard", (3.3, 8.3, -.26), (6, 3.5, .07), color=".39 .45 .35 1")
    box("opposite_facade", (3.3, 8.9, 2.45), (5.9, .12, 2.45), color=".60 .58 .52 1")
    for index, x in enumerate((1.2, 3.2, 5.2, 7.2)):
        box(f"facade_window_{index}", (x, 8.77, 1.58), (.55, .03, .58), color=".32 .40 .44 1")

    # Low profile charging pad, with the status lamp and charger at the rear.
    x, y = DOCK
    box("dock_pad", (x, y, .021), (.52, .31, .021), color=".20 .23 .25 1")
    box("dock_charger", (x-.40, y, .12), (.11, .32, .10), color=".17 .20 .22 1")
    box("dock_indicator", (x-.39, y, .222), (.025, .10, .005), color=".19 .85 .63 1")
    for index, dy in enumerate((-.29, .29)):
        box(f"dock_guide_{index}", (x+.14, y+dy, .045), (.31, .014, .005), color=".68 .76 .72 1")
    # Keep supplies in staging areas and leave the doorway and window wall clear.
    for index, z in enumerate((.045, .082, .119, .156, .193)):
        box(f"drywall_sheet_{index}", (6.02, .48, z), (.42, .29, .016),
            color=".76 .70 .58 1")
    box("drywall_pallet_front", (6.02, .29, .015), (.42, .035, .015), color=".45 .32 .21 1")
    box("drywall_pallet_back", (6.02, .66, .015), (.42, .035, .015), color=".45 .32 .21 1")

    box("toolbox_body", (3.65, .57, .13), (.24, .13, .11), color=".19 .22 .23 1")
    box("toolbox_lid", (3.65, .57, .249), (.25, .14, .023), color=".74 .26 .10 1")
    box("toolbox_handle", (3.65, .57, .293), (.074, .016, .012), color=".14 .16 .17 1")
    for index, dx in enumerate((-.067, .067)):
        box(f"toolbox_handle_mount_{index}", (3.65+dx, .57, .276), (.014, .016, .02),
            color=".14 .16 .17 1")
    for index, dx in enumerate((-.15, .15)):
        box(f"toolbox_latch_{index}", (3.65+dx, .432, .222), (.026, .012, .033),
            color=".54 .57 .56 1")
    cylinder("compound_bucket", (4.18, .48, .13), .133, .13, ".86 .86 .80 1")
    cylinder("compound_bucket_band", (4.18, .48, .135), .135, .045, ".24 .40 .54 1")
    cylinder("compound_bucket_lid", (4.18, .48, .267), .144, .013, ".54 .57 .53 1")

    # Masonry delivery in the study; a board stack and pipe bundle in the bedroom.
    for i,x in enumerate((-3.12,-2.62,-2.12)):
        box(f"pallet_runner_{i}",(x,.82,.055),(.065,.50,.055),color=".47 .33 .21 1")
    for i in range(5):
        box(f"pallet_deck_{i}",(-2.62,.42+.20*i,.128),(.63,.085,.018),color=".64 .48 .31 1")
    for layer in range(3):
        for row in range(3):
            for col in range(3):
                x=-3.01+.38*col+.035*(layer%2)
                y=.53+.27*row
                box(f"block_{layer}_{row}_{col}",(x,y,.236+.18*layer),(.181,.126,.088),
                    color=(".65 .43 .30 1" if (row+col)%2 else ".70 .47 .32 1"))
    for i in range(7):
        box(f"plywood_{i}",(8.83,3.10,.018+i*.037),(1.06,.54,.018),
            color=(".70 .53 .35 1" if i%2 else ".78 .63 .43 1"))
    for i in range(5):
        ET.SubElement(world,"geom",name=f"pipe_{i}",type="cylinder",
                      fromto=_values((8.02,.25+.14*i,.071,9.82,.25+.14*i,.071)),
                      size=".067",rgba=".37 .42 .44 1")

    for prefix, center_x, center_y in (("ladder", .30, 3.62), ("b01_ladder", 3.20, 3.62)):
        for index, y in enumerate((center_y-.21, center_y+.21)):
            box(f"{prefix}_rail_{index}", (center_x, y, .93), (.030, .024, .94),
                color=".62 .64 .65 1", euler=(0, -.21, 0))
        for index, z in enumerate((.28, .55, .82, 1.09, 1.36, 1.63)):
            x = center_x + (.93 - z) * .213
            box(f"{prefix}_rung_{index}", (x, center_y, z), (.030, .207, .016),
                color=".50 .54 .55 1")
    for index, y in enumerate((2.90, 3.03, 3.16)):
        box(f"timber_{index}", (1.25, y, .045), (.72, .057, .038), color=".66 .48 .29 1")
    box("junction_box", (5.88, length-.025, 1.12), (.045, .025, .052), color=".52 .53 .49 1")
    box("conduit", (5.88, length-.018, 1.92), (.009, .009, .75), color=".56 .57 .54 1")
    for index, x in enumerate((1.4, 4.75)):
        box(f"ceiling_light_{index}", (x, 2.65, height-.023), (.55, .095, .024),
            color=".89 .91 .92 1", cutaway=True)
        ET.SubElement(world, "light", name=f"room_light_{index}", pos=f"{x} 2.65 2.65",
                      dir="0 0 -1", diffuse=".50 .48 .44", castshadow="false")
    ET.SubElement(world, "light", name="daylight", pos="5.2 6.3 3.7",
                  dir="-.27 -1 -.56", diffuse=".52 .58 .63", castshadow="false")

    return room, {"go2-concrete.png": _concrete()}

# Blender (headless) step of the deploy asset pipeline. Run through tools/convert.mjs:
#   Blender -b -P tools/convert.py -- <assets-src dir> <out dir>
# Writes <out>/heroes/<hero>.glb (skinned model, no animation) and <out>/anims.glb (one armature, every clip as an action).
import os
import sys

import bpy

src, out = sys.argv[sys.argv.index("--") + 1:][:2]
os.makedirs(os.path.join(out, "heroes"), exist_ok=True)


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def import_fbx(path):
    before = set(bpy.data.objects)
    bpy.ops.import_scene.fbx(filepath=path, automatic_bone_orientation=False, ignore_leaf_bones=False)
    return [o for o in bpy.data.objects if o not in before]


heroes = sorted(h for h in os.listdir(os.path.join(src, "characters")) if os.path.exists(os.path.join(src, "characters", h, "model.fbx")))
for hero in heroes:
    reset()
    import_fbx(os.path.join(src, "characters", hero, "model.fbx"))
    for a in list(bpy.data.actions):
        bpy.data.actions.remove(a)
    bpy.ops.export_scene.gltf(filepath=os.path.join(out, "heroes", hero + ".glb"), export_format="GLB", export_animations=False, export_skins=True)
    print(f"[convert] hero {hero}")

# Animations: built on the animation rig itself, not on a hero. Hero files can use other bone scales
# (one Mixamo character is 10x the others), and the game keeps each hero's own bone lengths anyway.
clips = sorted(f[:-4] for f in os.listdir(os.path.join(src, "animations")) if f.endswith(".fbx"))
reset()
import_fbx(os.path.join(src, "animations", clips[0] + ".fbx"))
arm = next(o for o in bpy.data.objects if o.type == "ARMATURE")
for o in list(bpy.data.objects):
    if o.type == "MESH":
        bpy.data.objects.remove(o)
if arm.animation_data:
    arm.animation_data.action = None
for a in list(bpy.data.actions):
    bpy.data.actions.remove(a)

for name in clips:
    objs = import_fbx(os.path.join(src, "animations", name + ".fbx"))
    action = next((o.animation_data.action for o in objs if o.animation_data and o.animation_data.action), None)
    if action:
        action.name = name
        action.use_fake_user = True
    for o in objs:
        bpy.data.objects.remove(o)

arm.animation_data_create()
for action in bpy.data.actions:
    track = arm.animation_data.nla_tracks.new()
    track.name = action.name
    track.strips.new(action.name, int(action.frame_range[0]), action)
    track.mute = True
bpy.ops.export_scene.gltf(
    filepath=os.path.join(out, "anims.glb"), export_format="GLB", export_animations=True,
    export_animation_mode="NLA_TRACKS", export_skins=True, export_force_sampling=True,
)
print(f"[convert] anims.glb with {len(bpy.data.actions)} clips")

# The approved plant and defuse of the Charge, as turns from rest, for moves.py.   Blender -b --factory-startup -P tools/cast/work.py -- work.npz
import bpy,os,sys,numpy as np
bpy.ops.wm.read_factory_settings(use_empty=True); bpy.context.scene.render.fps=30
bpy.ops.import_scene.gltf(filepath=os.path.join(os.path.dirname(os.path.abspath(__file__)),"../../assets-src/charge/game.glb"))
r=next(o for o in bpy.data.objects if o.type=="ARMATURE" and any("Hips" in b.name for b in o.data.bones)); c=next(o for o in bpy.data.objects if o.type=="ARMATURE" and o!=r)
print("ACTS",[(a.name,a.frame_range[:],[s.identifier for s in a.slots]) for a in bpy.data.actions]); res={}
def play(o,a):
  o.animation_data_create(); [setattr(t,"mute",True) for t in o.animation_data.nla_tracks]; o.animation_data.action=a
  s=[s for s in a.slots if o.animation_data.action_slot is None or True]; o.animation_data.action_slot=next((x for x in a.slots if o.name in x.identifier),a.slots[0])
for k in ("plant","defuse"):
  A=[a for a in bpy.data.actions if k in a.name]
  for o in (r,c): play(o, next((a for a in A if any(o.name in s.identifier for s in a.slots)),A[0]))
  e=int(round(A[0].frame_range[1])); T=[];H=[];W=[];names=[b.name for b in r.pose.bones]; cn=("wristRight","wristLeft","touchRight","touchLeft")
  for f in range(0,e+1):
    bpy.context.scene.frame_set(f); T.append([((r.matrix_world@b.matrix).to_quaternion()@(r.matrix_world@b.bone.matrix_local).to_quaternion().inverted())[:] for b in r.pose.bones]); H.append((r.matrix_world@r.pose.bones[next(n for n in names if "Hips" in n)].matrix).translation[:])
    W.append([[*(c.matrix_world@c.pose.bones[n].matrix).translation] for n in cn])
  res[k+"/turn"]=np.array(T);res[k+"/hip"]=np.array(H);res[k+"/hands"]=np.array(W);res[k+"/names"]=np.array(names); wi=next(i for i,n in enumerate(names) if n.endswith("RightHand"))
  bpy.context.scene.frame_set(30); print(k,e,"hip",np.round(H[30],2),"wristR charge",np.round(W[30][0],3),"rider wrist",np.round((r.matrix_world@r.pose.bones[wi].matrix).translation[:],3),r.location[:])
np.savez_compressed(sys.argv[-1],**res)

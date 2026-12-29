# The game motion clips as plain numbers for moves.py.   Blender -b --factory-startup -P tools/cast/clips.py -- clips.npz
import bpy,glob,os,sys,numpy as np,math
R=os.path.join(os.path.dirname(os.path.abspath(__file__)),"../../assets-src/animations/"); res={}
bpy.ops.wm.read_factory_settings(use_empty=True)
for f in sorted(glob.glob(R+"*.fbx")):
  k=os.path.basename(f)[:-4]; before=set(bpy.data.objects); bpy.ops.import_scene.fbx(filepath=f,automatic_bone_orientation=False,use_anim=True)
  new=[o for o in bpy.data.objects if o not in before]; a=next(o for o in new if o.type=="ARMATURE"); act=a.animation_data.action; s,e=act.frame_range; fps=bpy.context.scene.render.fps
  names=[b.name for b in a.pose.bones]; Q=[];L=[]
  for t in range(int(s),int(e)+1):
    bpy.context.scene.frame_set(t); Q.append([b.matrix_basis.to_quaternion()[:] for b in a.pose.bones]); hip=a.pose.bones[next(i for i,n in enumerate(names) if n.endswith("Hips"))]; L.append((a.matrix_world@hip.matrix).translation[:])
  res[k+"/q"]=np.array(Q,np.float32); res[k+"/hip"]=np.array(L,np.float32); res[k+"/names"]=np.array(names); res[k+"/rest"]=np.array([[*(a.matrix_world@b.matrix_local).to_quaternion()] for b in a.data.bones]); res[k+"/hiprest"]=np.array((a.matrix_world@a.data.bones[next(n for n in names if n.endswith("Hips"))].head_local)[:])
  h=np.array(L); print("CLIP",k,"frames",len(Q),"fps",fps,"bones",len(names),names[0],"hip range",np.round(h.min(0),2),np.round(h.max(0),2),"rest",np.round(res[k+"/hiprest"],2),"scale",a.scale[0])
  for o in new: bpy.data.objects.remove(o)
  for x in list(bpy.data.armatures): bpy.data.armatures.remove(x)
  for x in list(bpy.data.actions): bpy.data.actions.remove(x)
np.savez_compressed(sys.argv[-1],**res)

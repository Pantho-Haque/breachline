# Checks a finished reel: the real skin, clothes and shoes against the floor, every 6th frame.   Blender -b <hero>.blend -P tools/cast/floor.py
import bpy,numpy as np
sc=bpy.context.scene; r=next(o for o in bpy.data.objects if o.name.endswith("_rig")); h=r.name[:-4]; mk=sorted((m.frame,m.name) for m in sc.timeline_markers)
ob=[o for o in bpy.data.objects if o.type=="MESH" and o.name.startswith(h+"_") and any(m.type=="ARMATURE" for m in o.modifiers)]
for o in ob:
  for m in o.modifiers:
    if m.type!="ARMATURE": m.show_viewport=False
lo={}
for f in range(1,sc.frame_end+1,6):
  sc.frame_set(f); dg=bpy.context.evaluated_depsgraph_get(); n=[x for x in mk if x[0]<=f][-1][1]
  for o in ob:
    e=o.evaluated_get(dg); me=e.data; a=np.empty(len(me.vertices)*3,np.float32); me.vertices.foreach_get("co",a); M=np.array(e.matrix_world); z=a.reshape(-1,3)@M[2,:3]+M[2,3]; k=(n,o.name.split("_",1)[1]); lo[k]=min(lo.get(k,(9,0)),(float(z.min()),f))
by={}
for (n,p),(z,f) in lo.items(): by.setdefault(n,[]).append((round(z*1000),p,f))
print("F",h,"under 8 mm:",{n:[x for x in sorted(v) if x[0]<-8] for n,v in by.items() if min(v)[0]<-8}); print("F",h,"shoe lowest:",{n:min(x[0] for x in v if x[1].startswith(("shoe","sandal"))) for n,v in by.items()})

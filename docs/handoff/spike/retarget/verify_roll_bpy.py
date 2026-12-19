"""Cross-check mhrig.vec_roll_to_mat3 against Blender itself (bpy as a module): build the game_engine rig
as a Blender armature from head/tail/roll and compare bone.matrix_local with our numpy rest matrices."""
import sys, os
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
import numpy as np
import bpy
import mhrig

t = mhrig.build('a')
arm = bpy.data.armatures.new('mh')
obj = bpy.data.objects.new('mh', arm)
bpy.context.collection.objects.link(obj)
bpy.context.view_layer.objects.active = obj
bpy.ops.object.mode_set(mode='EDIT')
C = mhrig.C_B2Y
for i, n in enumerate(t.names):
    eb = arm.edit_bones.new(n)
    eb.head = (C.T @ t.head[i]).tolist()
    eb.tail = (C.T @ t.tail[i]).tolist()
    eb.roll = float(t.roll[i])
    if t.parent[i] >= 0:
        eb.parent = arm.edit_bones[t.names[t.parent[i]]]
bpy.ops.object.mode_set(mode='OBJECT')
worst = 0
for i, n in enumerate(t.names):
    m = np.array(arm.bones[n].matrix_local)[:3, :3]
    ours = C.T @ t.Rbind[i]
    worst = max(worst, np.abs(m - ours).max())
print('blender', bpy.app.version_string, 'bones', len(arm.bones), 'max |matrix_local - numpy| =', worst)
assert worst < 2e-5

import json, os
os.makedirs(os.environ.get('GFX_OUT','/tmp/gfx'), exist_ok=True)
base=os.environ.get('GFX_OUT','/tmp/gfx')
hero={'at':[39.3,176,-6.3],'yaw':0,'angle':0.55,'dist':2.3}
res=[1076,3.6,-2406.5,950,8,-2402]
rows=[
 ('1_ink', res, 'day/clear', {'ink':1}, {'ink':0}),
 ('2_halftone', 'square', 'day/clear', {'halftone':1}, {'halftone':0}),
 ('3_cel', 'hero', 'day/clear', {'cel':1}, {'cel':0}),
 ('4_offset', 'hero', 'day/clear', {'offset':1}, {'offset':0}),
 ('5_bloom', 'square', 'night/clear', {'bloom':True}, {'bloom':False}),
 ('6_volumetric', 'street', 'night/fog', {'volumetric':True}, {'volumetric':False}),
 ('7_wet', 'street', 'night/rain', {'wet':True}, {'wet':False}),
 ('8_grading', 'river', 'sunset/clear', {'grading':True}, {'grading':False}),
]
shots=[]
for n,v,c,on,off in rows:
    shots.append({'file':n+'_on','view':v,'cond':c,'style':'off','set':on,'hero':hero})
    shots.append({'file':n+'_off','view':v,'cond':c,'style':'off','set':off,'hold':True})
json.dump({'size':[960,540],'out':base+'/looks/elements','shots':shots},open(base+'/el.json','w'))

import json, os
os.makedirs(os.environ.get('GFX_OUT','/tmp/gfx'), exist_ok=True)
base=os.environ.get('GFX_OUT','/tmp/gfx')
hero={'at':[39.3,176,-6.3],'yaw':0,'angle':0.55,'dist':2.3}
views=[('1_square_day','square','day/clear'),('2_square_night','square','night/clear'),('3_residential_day',[1076,3.6,-2406.5,950,8,-2402],'day/clear'),
       ('4_river_sunset','river','sunset/clear'),('5_rain_night','street','night/rain'),('6_hero_day','hero','day/clear')]
shots=[{'file':n,'view':v,'cond':c,'style':'light','hero':hero} for n,v,c in views]
json.dump({'size':[960,540],'out':base+'/A/raw','shots':shots},open(base+'/a.json','w'))

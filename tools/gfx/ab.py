import json, os
os.makedirs(os.environ.get('GFX_OUT','/tmp/gfx'), exist_ok=True)
base=os.environ.get('GFX_OUT','/tmp/gfx')
views=[('square_day','square','day/clear'),('square_night','square','night/clear'),('residential_day',[1076,3.6,-2406.5,950,8,-2402],'day/clear'),
       ('river_sunset','river','sunset/clear'),('rain_night','street','night/rain'),('hero_day','hero','day/clear')]
shots=[{'file':f'{n}_{tag}','view':v,'cond':c,'style':st, 'hold':tag=='B', 'hero':{'at':[39.3,176,-6.3],'yaw':0,'angle':0.55,'dist':2.3}} for n,v,c in views for tag,st in (('A','light'),('B','off'))]
json.dump({'size':[960,540],'out':base+'/looks/raw','shots':shots},open(base+'/ab.json','w'))

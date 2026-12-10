"""Bake the harbour street plans into the native course used by both simulations."""
import math
import sys

# In order of travel. Gates stay in world order across all sixteen surveys.
DISTRICTS = [
    [("Lantern Square","triangle",0,0,0), ("Container Maze","grid",0,18,2)],
    [("Customs Fingers","fan",0,16,1), ("Bonded Arcade","arcade",0,0,0)],
    [("Slipway Basin","dock",1,18,1), ("Tide Gauge Locks","lock",0,14,1)],
    [("Signal Ladder","rail",1,16,-3), ("Ballast Switchback","switchback",0,0,0)],
    [("Weighbridge","spine",2,18,2), ("Kiln Crescent","crescent",0,0,0)],
    [("Propeller Court","pinwheel",0,0,0), ("Repair Galleries","galleries",0,0,0)],
    [("Freight Diamond","diamond",0,0,0), ("Cold Store Yards","courts",0,0,0)],
    [("Passenger Quay","promenade",0,0,0), ("Ferry Interchange","ferry",3,18,2)],
]


class Plan:
    def __init__(self, spec):
        self.name, self.kind, self.turn, a, b = spec
        self.points = []
        self.edges = []
        self.props = []
        self.gates = []
        # Gate IDs stay in world order; template builders address local directions.
        for g in range(8):
            angle = g * math.pi / 4
            self.points.append((round(3200*math.sin(angle)),0,round(3200*math.cos(angle))))
        self.gates = [(g+2*self.turn)%8 for g in range(8)]
        getattr(self,self.kind)(a,b)

    def rotate(self,x,z):
        for _ in range(self.turn):
            x,z = z,-x
        return x,z

    def point(self,x,z,height=0):
        x,z = self.rotate(x,z)
        self.points.append((round(100*x),round(100*height),round(100*z)))
        return len(self.points)-1

    def path(self,*points):
        self.edges.extend(zip(points,points[1:]))

    def prop(self,kind,x,z,width,depth,height,turn=0):
        x,z = self.rotate(x,z)
        self.props.append((kind,round(100*x),round(100*z),round(100*width),round(100*depth),round(100*height),(turn+self.turn)%4))

    def survey(self, points, streets, approaches):
        """Build connected polylines, then attach the eight signed gates clockwise."""
        nodes=[self.point(x,z) for x,z in points]
        for street in streets:
            self.path(*(nodes[i] for i in street))
        for gate,approach in zip(self.gates,approaches,strict=True):
            self.path(gate,nodes[approach])

    def triangle(self,a,b):
        # A clock island splits the south approach into two diagonal streets.
        self.survey([(-17,15),(0,15),(17,15),(9,0),(0,-19),(-9,0)],
                    [(0,1,2,3,4,5,0)], [1,2,3,4,4,4,5,0])
        self.prop("CLOCK",0,5,4,4,10)

    def arcade(self,a,b):
        # Two staggered shopping streets meet under the canopy at the dogleg.
        self.survey([(-16,17),(-16,0),(-16,-16),(0,17),(0,0),(14,0),(14,-16),(14,17)],
                    [(0,1,2),(0,3,4,5,6),(5,7),(2,6)], [3,7,5,6,6,2,1,0])
        self.prop("MARKET",-8,8,4,6,3)
        self.prop("MARKET",7,-8,3,5,3)

    def switchback(self,a,b):
        self.survey([(-16,19),(9,19),(17,11),(-14,-7),(-14,-17),(16,-17)],
                    [(0,1,2,3,4,5)], [1,2,2,5,5,4,3,0])
        self.prop("TRACK",-10,8,6,9,0)
        self.prop("TRACK",9,-7,6,10,0)

    def crescent(self,a,b):
        self.survey([(-18,15),(-21,0),(-12,-16),(3,-19),(17,-10),(19,7),(8,16),(-4,6)],
                    [(0,1,2,3,4,5,6),(0,7,6)], [6,6,5,4,3,2,1,0])
        self.prop("KILN",0,-5,7,7,8)

    def pinwheel(self,a,b):
        # Four staggered elbows join the central crossing.
        self.survey([(0,0),(-6,15),(-18,15),(15,6),(15,18),(6,-15),(18,-15),(-15,-6),(-15,-18)],
                    [(2,1,0,5,6),(4,3,0,7,8)], [1,4,3,6,5,8,7,2])
        self.prop("BUOY",-9,4,3,3,5)
        self.prop("BUOY",9,-4,3,3,5)

    def galleries(self,a,b):
        self.survey([(-18,16),(-4,16),(-4,0),(-4,-16),(12,-16),(12,0),(19,11),(14,20),(-18,-7)],
                    [(0,1,2,3,4,5,6,7,1),(2,5),(8,2)], [1,7,6,4,3,3,8,0])
        self.prop("WATER",4,-8,5,6,1)
        self.prop("SHED",5,9,4,5,5)

    def diamond(self,a,b):
        self.survey([(0,20),(20,0),(0,-20),(-20,0),(0,0)],
                    [(0,1,2,3,0),(3,4,1)], [0,0,1,1,2,2,3,3])
        self.prop("BUOY",0,10,3,3,6)
        self.prop("TRACK",0,-9,4,4,0)

    def courts(self,a,b):
        self.survey([(-17,18),(0,18),(0,0),(-17,0),(16,0),(16,-18),(0,-18)],
                    [(0,1,2,3,0),(2,4,5,6,2)], [1,1,4,5,6,6,3,0])
        self.prop("STORE",-8.5,9,6,6,6)
        self.prop("STORE",8,-9,5,6,5)

    def promenade(self,a,b):
        self.survey([(-20,13),(-7,18),(8,16),(20,7),(7,-2),(0,-14),(-14,-17)],
                    [(0,1,2,3),(1,4,5,6),(3,4)], [1,2,3,4,5,6,0,0])
        self.prop("MARKET",-12,3,5,5,4)
        self.prop("WATER",-9,-6,9,6,1)

    def grid(self,a,b):
        g=self.gates
        rows=[[self.point(x,z) for x in [-a,b,a]] for z in [17,0,-17]]
        for row in rows:self.path(*row)
        for col in zip(*rows):self.path(*col)
        for gate,node in zip(g,[rows[0][1],rows[0][2],rows[1][2],rows[2][2],rows[2][1],rows[2][0],rows[1][0],rows[0][0]]):
            self.path(gate,node)
        for x in [(-a+b)/2,(a+b)/2]:
            for z in [-8.5,8.5]:
                self.prop("CARGO",x,z,min(4.98,a-abs(b)-9.8),6.8,4.9 if z*x>0 else 2.5)

    def dock(self,a,b):
        g=self.gates
        nw=self.point(-a,17); ne=self.point(a,17)
        w=self.point(-a,b); e=self.point(a,b)
        sw=self.point(-a,-18); se=self.point(a,-18); bottom=self.point(b,-18)
        self.path(g[7],nw,w,sw,bottom,se,e,ne,g[1])
        for gate,node in [(6,w),(5,sw),(4,bottom),(3,se),(2,e)]:
            self.path(g[gate],node)
        # The north gate joins one shoulder, leaving the other end of the U open.
        self.path(g[0],nw)
        self.prop("WATER",0,2,2*a-13,23,1)
        self.prop("GANTRY",0,6,2*a-15,1.6,9)

    def rail(self,a,b):
        g=self.gates
        ws=[self.point(-a,z) for z in [19,b,-18]]
        es=[self.point(a,z) for z in [19,b+3,-18]]
        self.path(g[7],*ws,g[5]);self.path(g[1],*es,g[3])
        self.path(g[0],ws[0]);self.path(g[4],es[2])
        self.path(g[6],ws[1]);self.path(g[2],es[1])
        self.path(ws[0],es[0]);self.path(ws[1],es[1]);self.path(ws[2],es[2])
        for low,high in [(-18,b),(b+3,19)]:
            if high-low>10:self.prop("TRACK",0,(low+high)/2,6,high-low-9.8,0)

    def fan(self,a,b):
        g=self.gates
        throat=self.point(b,-13)
        lead=self.point(0,-22)
        self.path(g[4],lead,throat)
        self.path(g[3],lead,g[5])
        for gate,x,z in [(6,-22,-3),(7,-a,14),(0,b,19),(1,a,14),(2,22,-3)]:
            finger=self.point(x,z)
            self.path(throat,finger,g[gate])
        # Booths sit on the islands between the fan lanes. Choose the spot
        # with most room around the cabin, including the car's shoulders.
        for left,right in [(-22,-5),(4,22)]:
            space, bx, bz = max((self.clearance(x,z,2.5,3.8),x,z)
                                for x in range(left,right) for z in range(0,20))
            if space>=4.9:self.prop("BOOTH",bx,bz,1.6,3,2.6)

    def clearance(self,x,z,width,depth):
        x,z=self.rotate(x,z)
        radius=math.hypot(width,depth)/2
        nearest=100.0
        for start,end in self.edges:
            ax,_,az=self.points[start];bx,_,bz=self.points[end]
            ax,az,bx,bz=ax/100,az/100,bx/100,bz/100
            dx,dz=bx-ax,bz-az
            t=max(0,min(1,((x-ax)*dx+(z-az)*dz)/(dx*dx+dz*dz)))
            nearest=min(nearest,math.hypot(ax+t*dx-x,az+t*dz-z))
        return nearest-radius

    def spine(self,a,b):
        g=self.gates
        spine=[self.point(b,z) for z in [19,3,-16]]
        self.path(g[0],*spine,g[4])
        for i,(left,right,z) in enumerate([(7,1,19),(6,2,3),(5,3,-16)]):
            self.path(g[left],self.point(-a,z),spine[i],self.point(a,z),g[right])
        for x in [(-a+b)/2-1,(a+b)/2+1]:
            for z in [-6.5,11]:
                self.prop("SHED",x,z,3.4,4.5,3.6)

    def lock(self,a,b):
        g=self.gates
        north=self.point(b,18);south=self.point(-b,-18);mid=self.point(0,0)
        for sign,upper,outer,lower in [(1,1,2,3),(-1,7,6,5)]:
            top=self.point(sign*a,14);side=self.point(sign*(a+4),0);bottom=self.point(sign*a,-14)
            self.path(north,top,side,bottom,south)
            for gate,node in [(upper,top),(outer,side),(lower,bottom)]:self.path(g[gate],node)
            self.prop("WATER",sign*(a+3)/2,0,3.8,9,1)
        self.path(g[0],north,mid,south,g[4])

    def ferry(self,a,b):
        g=self.gates
        # The upper and lower streets cross in plan but share no node there.
        self.path(g[0],self.point(b,19,2.6),self.point(b,7,5.6),self.point(b,-7,5.6),self.point(b,-19,2.6),g[4])
        lower=[]
        for sign,upper,outer,lower_gate in [(1,1,2,3),(-1,7,6,5)]:
            top=self.point(sign*a,17);side=self.point(sign*a,0);bottom=self.point(sign*a,-17)
            self.path(g[0],top,side,bottom,g[4])
            self.path(g[upper],top);self.path(g[outer],side);self.path(g[lower_gate],bottom)
            lower.append(side)
        self.path(*lower)
        self.prop("GANTRY",b,11,14,2,12)


def write_header(out):
    plans=[Plan(spec) for district in DISTRICTS for spec in district]
    for i,p in enumerate(plans):
        print(f'static const JunctionNode nodes_{i}[] = {{',file=out)
        print(','.join('{%d,%d,%d}'%n for n in p.points)+'};',file=out)
        print(f'static const JunctionEdge edges_{i}[] = {{',file=out)
        print(','.join('{%d,%d}'%e for e in p.edges)+'};',file=out)
        if p.props:
            print(f'static const JunctionProp props_{i}[] = {{',file=out)
            print(','.join('{%s,%d,%d,%d,%d,%d,%d}'%k for k in p.props)+'};',file=out)
    print('static const Junction layouts[] = {',file=out)
    for i,p in enumerate(plans):
        props=f'props_{i}' if p.props else 'NULL'
        print(f'{{"{p.name}","{p.kind}",{len(p.points)},{len(p.edges)},{len(p.props)},nodes_{i},edges_{i},{props}}},',file=out)
    print('};',file=out)

if __name__=='__main__':
    write_header(sys.stdout)

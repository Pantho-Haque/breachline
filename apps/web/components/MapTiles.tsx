// The map picker (menu and party lobby): a picture per map, and Random, which is two tiles wide so eight cells fill.
import { MAPS, type MapId } from "@breachline/game";

const pic = (id: string) => `url(/ui/maps/${id}.webp)`;
export const mapLabel = (id: string) => (Object.hasOwn(MAPS, id) ? MAPS[id as MapId].name : "Random map");
/** A map's picture under a shade its name stays readable on; Random shows three of them side by side. */
export const mapPicture = (id: string) => Object.hasOwn(MAPS, id)
  ? { backgroundImage: `linear-gradient(transparent 20%, rgba(8, 11, 16, 0.88)), ${pic(id)}` }
  : { backgroundImage: `linear-gradient(rgba(8, 11, 16, 0.25), rgba(8, 11, 16, 0.88)), ${pic("kiln")}, ${pic("mirpur")}, ${pic("uttara")}`, backgroundSize: "cover, 34% 100%, 34% 100%, 34% 100%", backgroundPosition: "center, left, center, right", backgroundRepeat: "no-repeat" };

export function MapTiles({ value, onPick }: { value: string; onPick: (id: string) => void }) {
  return (
    <div className="home-maps" role="radiogroup" aria-label="Map">
      {["random", ...Object.keys(MAPS)].map((id) => (
        <button key={id} type="button" role="radio" aria-checked={value === id} style={mapPicture(id)} onClick={() => onPick(id)}>{mapLabel(id)}</button>
      ))}
    </div>
  );
}

import './ui/style.css';
import { Game } from './core/Game';

const game = new Game(document.getElementById('game') as HTMLCanvasElement);
// exposed for debugging and the automated play test
(window as unknown as { __game: Game }).__game = game;
game.init().catch((e) => {
  console.error(e);
  game.ui.error(e instanceof Error ? e.message : String(e));
});

import app from './app.js';
import { ensureInitialized } from './services/data.service.js';

const PORT = Number(process.env.PORT || 3000);

await ensureInitialized();

app.listen(PORT, () => {
  console.log(`Alcovia tool service listening on http://localhost:${PORT}`);
});

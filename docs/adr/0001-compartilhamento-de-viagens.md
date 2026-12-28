# ADR 0001: Compartilhamento de viagens por link

- **Status:** Aceito em 2026-12-28
- **Issue:** #124
- **Implementação:** #125 (API D1), #126 (mídia no R2), #127 (compartilhar), #128 (abrir link), #129 (sync), #130 (galeria compartilhada), #131 (segurança), #132 (e2e)

## Contexto

O Andia é local-first: viagens, paradas e mídia ficam no aparelho (AsyncStorage e arquivos). O Worker em `worker/` só faz busca de lugares e IA, sem nenhum armazenamento.

Queremos que cada viagem tenha um **link de compartilhamento único**. Quem abre o link vê a viagem, adiciona e edita paradas e envia fotos para uma galeria compartilhada, sem perder o funcionamento offline.

## Decisão

1. **Backend no mesmo Worker**: Cloudflare **D1** para viagens, paradas e metadados de mídia; **R2** (bucket privado) para as fotos.
2. **Sem login no v1.** O link é a permissão. Cada pessoa escolhe um nome de exibição, guardado só no aparelho.
3. **Dois tokens separados:**
   - `shareToken`: vai no link e dá o papel `editor`.
   - `ownerToken`: fica só no aparelho de quem compartilhou e é o único que regenera ou revoga links.
4. **Tabela de links com `role`**: o v1 só emite `editor`, mas o schema já aceita `viewer`, para um link "só ver" futuro sem migração destrutiva.
5. **Tokens só em header** (`Authorization: Bearer <token>`), nunca em URL de API, porque os logs do Worker amostram 100% das requisições (`head_sampling_rate: 1`).
6. **Sincronização por polling** com **cursor de revisão gerado pelo servidor**. Nada depende do relógio dos aparelhos.
7. **Só fotos são compartilhadas no v1.** Vídeos ficam no aparelho.
8. **Fotos comprimidas no cliente** (com miniatura), limite de **5 MB por foto** e **200 MB por viagem**, servidas por **URLs assinadas pelo próprio Worker** que expiram em 10 minutos. Os objetos são apagados do R2 junto com a mídia ou a viagem.

## Modelo de acesso

### Tokens

- 128 bits aleatórios (`crypto.getRandomValues`), em base64url (22 caracteres).
- O D1 guarda só o **SHA-256** de cada token. Um vazamento do banco não expõe links válidos. Um hash rápido basta, porque os tokens têm alta entropia.
- O `shareToken` é mostrado ao dono ao criar ou regenerar o link e fica salvo nos aparelhos dos participantes. O `ownerToken` é devolvido uma única vez, ao criar o compartilhamento, e fica salvo só no aparelho do dono.

### Link

- Web: `https://andia.expo.app/t/<shareToken>`. Nativo: `andia://t/<shareToken>`; o scheme `andia` já existe no `app.json`. Universal/app links ficam em #128.
- A rota `/t/<token>` é do app (EAS Hosting), não do Worker. O app lê o token, guarda localmente e **troca a URL** (`router.replace`) por uma rota sem token, para ele não ficar no histórico.
- A página `/t/*` usa `Referrer-Policy: no-referrer` e `noindex`. Sem isso, o mapa (tiles do OpenStreetMap via Leaflet) poderia vazar a URL com o token no header `Referer`.

### Papéis e operações

| Operação                                       | `shareToken` (editor) | `ownerToken` |
| ---------------------------------------------- | --------------------- | ------------ |
| Ler a viagem e puxar mudanças                  | ✅                    | ✅           |
| Criar, editar e excluir paradas; reordenar     | ✅                    | ✅           |
| Enviar e remover fotos                         | ✅                    | ✅           |
| Regenerar o link (o antigo para de funcionar)  | ❌                    | ✅           |
| Revogar todos os links / parar de compartilhar | ❌                    | ✅           |
| Apagar a viagem compartilhada (D1 + R2)        | ❌                    | ✅           |

- Regenerar marca o link atual como revogado e cria outro. Todos os participantes perdem o acesso; o dono continua sincronizando com o `ownerToken`.
- Token inexistente ou revogado recebe a mesma resposta (`404`), para não revelar quais tokens já existiram.

## Modelo de dados (D1)

Esboço; os detalhes finais ficam em #125.

```sql
CREATE TABLE shared_trips (
  id               TEXT PRIMARY KEY,          -- gerado pelo servidor
  owner_token_hash TEXT NOT NULL UNIQUE,
  rev              INTEGER NOT NULL DEFAULT 0, -- última revisão emitida
  media_bytes      INTEGER NOT NULL DEFAULT 0, -- soma das fotos no R2
  created_at       TEXT NOT NULL,
  deleted_at       TEXT
);

CREATE TABLE share_links (
  id         TEXT PRIMARY KEY,
  trip_id    TEXT NOT NULL REFERENCES shared_trips (id),
  token_hash TEXT NOT NULL UNIQUE,
  role       TEXT NOT NULL CHECK (role IN ('editor', 'viewer')), -- v1 só emite 'editor'
  created_at TEXT NOT NULL,
  revoked_at TEXT
);

-- Viagem, paradas e mídia como documentos JSON versionados por revisão.
CREATE TABLE entities (
  trip_id    TEXT NOT NULL REFERENCES shared_trips (id),
  kind       TEXT NOT NULL CHECK (kind IN ('trip', 'place', 'media')),
  id         TEXT NOT NULL,
  rev        INTEGER NOT NULL,
  data       TEXT,                     -- JSON; NULL quando apagada (tombstone)
  deleted    INTEGER NOT NULL DEFAULT 0,
  updated_by TEXT,                     -- nome de exibição, só informativo
  updated_at TEXT NOT NULL,            -- relógio do servidor, só informativo
  PRIMARY KEY (trip_id, kind, id)
);
CREATE INDEX entities_by_rev ON entities (trip_id, rev);

CREATE TABLE media_objects (
  trip_id    TEXT NOT NULL REFERENCES shared_trips (id),
  media_id   TEXT NOT NULL,
  r2_key     TEXT NOT NULL,
  thumb_key  TEXT NOT NULL,
  bytes      INTEGER NOT NULL,          -- original + miniatura
  mime       TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (trip_id, media_id)
);
```

- Guardar as entidades como JSON deixa o schema do servidor estável enquanto os tipos do app evoluem. O cliente continua dono do `schemaVersion`. O Worker valida o formato e limita o tamanho de cada entidade (16 KB).
- O índice `(trip_id, rev)` é obrigatório: um poll sem mudanças precisa ler perto de 1 linha, e não a tabela inteira (o D1 cobra linhas varridas).

## Sincronização

### Revisões

- Toda escrita roda em um `batch` do D1, que é transacional: incrementa `shared_trips.rev` e grava as entidades com esse valor.
- O **cursor** do cliente é o último `rev` recebido. Nenhuma decisão usa o relógio do aparelho.

### API

| Método e rota                         | Token       | Uso                                                                                                           |
| ------------------------------------- | ----------- | ------------------------------------------------------------------------------------------------------------- |
| `POST /api/shared`                    | nenhum      | Cria a viagem compartilhada a partir do snapshot local. Devolve `tripId`, `shareToken`, `ownerToken` e `rev`. |
| `GET /api/shared`                     | share/owner | Viagem completa e `rev` atual (ao entrar pelo link).                                                          |
| `GET /api/shared/changes?since=<rev>` | share/owner | Mudanças com `rev > since`, inclusive exclusões. Paginado, com `hasMore`.                                     |
| `POST /api/shared/changes`            | share/owner | Envia mudanças locais em ordem. Devolve as entidades como ficaram e o novo `rev`.                             |
| `POST /api/shared/links/rotate`       | owner       | Revoga o link atual e devolve um `shareToken` novo.                                                           |
| `DELETE /api/shared/links`            | owner       | Revoga todos os links.                                                                                        |
| `DELETE /api/shared`                  | owner       | Apaga a viagem compartilhada, as entidades e os objetos no R2.                                                |
| `PUT /api/shared/media/:mediaId`      | share/owner | Upload da foto (e `PUT …/thumb` para a miniatura).                                                            |
| `POST /api/shared/media/urls`         | share/owner | Devolve URLs assinadas para uma lista de `mediaId`.                                                           |
| `GET /m/<key>?exp=&sig=`              | assinatura  | Entrega o objeto do R2 se a assinatura e a expiração forem válidas.                                           |

A criação (`POST /api/shared`) é a única rota sem token: ela é limitada por IP (`RATE_LIMITER`) e pelo tamanho do snapshot, para não virar porta de abuso de armazenamento. O token vai sempre em `Authorization: Bearer`. O nome de exibição vai no corpo das mudanças (`author`) e não serve como autenticação.

### Conflitos

- **Last-write-wins por entidade, na ordem em que o servidor recebe.** Se duas pessoas editam a mesma parada ao mesmo tempo, fica a última que chegou ao servidor.
- Reordenar mexe em várias paradas (`sequenceOrder`, ver `utils/stop-order.ts`). O cliente envia todas as paradas afetadas na mesma chamada, que o servidor aplica de uma vez.
- O limite de 4 mídias por parada também é verificado no servidor. Se duas fotos chegarem juntas, a quinta é recusada e o cliente mostra o motivo.

### Quando o cliente puxa mudanças

- Ao abrir o app e ao voltar para ele (`AppState` ativo no nativo, `visibilitychange` na web).
- Logo depois de enviar mudanças locais com sucesso.
- A cada **45 s** enquanto a viagem compartilhada estiver aberta na tela, com o app em primeiro plano e online.
- Pausa em segundo plano ou offline. Em caso de erro, backoff exponencial até 5 min.
- Mudanças locais ficam numa fila persistida no AsyncStorage e são reenviadas até o servidor confirmar.
- Viagens **não** compartilhadas não fazem nenhuma chamada de rede.

## Mídia

- **Só fotos no v1.** Vídeos de viagens compartilhadas ficam no aparelho, com um selo "só neste aparelho". Isso reduz custo e evita lidar com uploads grandes.
- **Compressão no cliente**, porque o Worker Free tem só 10 ms de CPU por requisição e não processa imagens:
  - lado maior em 2048 px, JPEG com qualidade ≈ 0,8;
  - miniatura de 400 px para a grade e o álbum;
  - nova dependência: `expo-image-manipulator` (funciona no nativo e na web).
- **Limites**, verificados no servidor:
  - 5 MB por foto já comprimida e 512 KB por miniatura;
  - 200 MB por viagem (soma em `shared_trips.media_bytes`);
  - teto global de 9 GB no bucket: acima disso, o upload responde "armazenamento cheio", para não passar do free tier.
- **Download por URL assinada pelo próprio Worker**:
  - assinatura HMAC-SHA-256 com o secret `MEDIA_URL_SECRET` (`wrangler secret`), validade de 10 minutos;
  - a URL não contém nenhum token de compartilhamento: só vale para um objeto e expira;
  - funciona igual no `wrangler dev`, com R2 local, o que permite os testes de #132 sem credenciais S3.
- **Remoção:**
  - apagar uma mídia apaga o original e a miniatura no R2 (`DeleteObject` é gratuito) e desconta de `media_bytes`;
  - apagar a viagem compartilhada remove tudo com o prefixo `trips/<tripId>/`.
- **Cache local**: fotos baixadas ficam guardadas com o mesmo armazenamento durável da galeria (#120 e #122), então continuam visíveis offline.

## Limites do plano Free e custo

| Serviço | Free tier (dez/2026)                                                                      | Impacto no desenho                                                                                                                                    |
| ------- | ----------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| R2      | 10 GB-mês, 1 milhão de operações Classe A e 10 milhões de Classe B por mês, egress grátis | 200 MB por viagem ≈ 50 viagens cheias. Teto global de 9 GB.                                                                                           |
| D1      | 5 milhões de linhas lidas e 100 mil escritas por dia, 500 MB por banco                    | Desde set/2026, as queries **falham** ao passar do limite diário. Por isso o índice por `rev` é obrigatório.                                          |
| Workers | 100 mil requisições por dia, 10 ms de CPU por requisição                                  | Polling a cada 45 s ≈ 80 requisições por hora por viagem aberta, ou ~1.250 horas de viagem aberta por dia. Nada de processamento de imagem no Worker. |

Vale acompanhar o uso pelo painel da Cloudflare e reavaliar o plano pago (US$ 5/mês) se o compartilhamento pegar.

## Consequências

### Positivas

- Fica tudo na stack que já existe (Worker, EAS Hosting, Cloudflare), sem novo provedor nem contas.
- O app continua 100% funcional offline e para viagens não compartilhadas.
- `role` e `ownerToken` deixam espaço para links só leitura e gestão de acesso sem refazer o schema.

### Riscos aceitos no v1

- **Não dá para remover uma pessoa específica.** Regenerar o link tira o acesso de todos, e o dono reenvia o novo link.
- **Perder o aparelho do dono** significa perder o `ownerToken`: ninguém mais regenera nem revoga. Exportar ou restaurar o token fica para depois.
- **Last-write-wins** pode perder uma das edições simultâneas na mesma parada.
- **Vídeos não são compartilhados.**
- **Quem tem o link edita tudo.** O app avisa isso claramente na hora de compartilhar (#131).

## Fora do escopo do v1

- Links "só ver" (`viewer`).
- Contas e login, e remoção individual de participantes.
- Tempo real (Durable Objects/WebSocket).
- Sincronização de vídeos.
- Merge de conflitos campo a campo.

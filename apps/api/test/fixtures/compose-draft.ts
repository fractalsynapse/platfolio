export const draftCompose = ['# Source file is shown unchanged.', 'services:', '  web:', '    build: .',
    '    ports: ["8080:8080"]', '    environment:', '      DATABASE_URL: ${DATABASE_URL}',
    '  db:', '    image: postgres:17', '    volumes: [data:/var/lib/postgresql/data]', 'volumes:', '  data:', ''].join('\r\n');

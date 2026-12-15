FROM python:3.12-slim AS api
WORKDIR /app
ENV PYTHONDONTWRITEBYTECODE=1
COPY prediction-requirements.txt ./
RUN pip install --no-cache-dir -r prediction-requirements.txt
COPY prediction_api.py export_prediction_models.py energy_benchmark.py prepare_new_york.py prepare_site_geography.py recommend_geographic_sites.py ./
COPY prediction_data/ ./prediction_data/
COPY docs/ ./docs/
CMD ["uvicorn", "prediction_api:app", "--host", "0.0.0.0", "--port", "8000"]

FROM node:24-alpine AS build
WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci
COPY vite.config.mjs ./
COPY src/ ./src/
COPY docs/ ./docs/
RUN npm run build

FROM nginx:alpine AS web
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/docs/ /usr/share/nginx/html/

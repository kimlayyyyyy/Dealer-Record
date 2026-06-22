FROM nginx:alpine

# Remove default nginx config
RUN rm /etc/nginx/conf.d/default.conf

# Copy custom nginx config
COPY nginx.conf /etc/nginx/conf.d/betman.conf

# Copy web app files
COPY index.html /usr/share/nginx/html/index.html
COPY app.js     /usr/share/nginx/html/app.js
COPY style.css  /usr/share/nginx/html/style.css
COPY recordings.html /usr/share/nginx/html/recordings.html

# Copy image assets
COPY image/ /usr/share/nginx/html/image/

EXPOSE 8000

CMD ["nginx", "-g", "daemon off;"]

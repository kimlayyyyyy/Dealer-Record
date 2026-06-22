FROM alpine:latest

RUN apk add --no-cache ffmpeg tzdata

ENV TZ=Asia/Phnom_Penh
RUN ln -snf /usr/share/zoneinfo/$TZ /etc/localtime && echo $TZ > /etc/timezone

WORKDIR /app
COPY record.sh .
RUN chmod +x record.sh

VOLUME /recordings

CMD ["./record.sh"]

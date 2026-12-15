# The digest names the image itself: the tag alone would take whatever is pushed under it next.
# Dependabot (.github/dependabot.yml) proposes the new digest when the image is rebuilt.
FROM ros:jazzy-ros-base@sha256:c7f97b40c5f31c00622bad14535a1fda6cc4d650f3c4c1b21e898cb68e68f75c

ENV DEBIAN_FRONTEND=noninteractive

# rosbridge_server とテスト用 pytest・flake8（ament_flake8）、ビルドツールを導入
RUN apt-get update && apt-get install -y --no-install-recommends \
    ros-jazzy-rosbridge-server \
    ros-jazzy-ament-flake8 \
    python3-pytest \
    python3-colcon-common-extensions \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /ros2_ws

# KaiRos のノードをイメージに組み込む（ビルドコンテキストはリポジトリルート）
COPY ros2_ws/src ./src
RUN . /opt/ros/jazzy/setup.sh && colcon build

# ROS 2 とワークスペースの環境を読み込んでからコマンドを実行する
COPY docker/ros_entrypoint.sh /kairos_entrypoint.sh
RUN chmod +x /kairos_entrypoint.sh
ENTRYPOINT ["/kairos_entrypoint.sh"]

EXPOSE 9090

# ros2 launch は PID 1 として動くと SIGTERM を無視し、docker stop の猶予（10 秒）後に
# SIGKILL されてしまう。SIGINT なら全ノードを正常終了させて 1 秒以内に止まる。
STOPSIGNAL SIGINT

CMD ["ros2", "launch", "kairos_nodes", "kairos.launch.py"]

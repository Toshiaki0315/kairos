FROM ros:jazzy-ros-base

ENV DEBIAN_FRONTEND=noninteractive

# rosbridge_server とテスト用 pytest、ビルドツールを導入
RUN apt-get update && apt-get install -y --no-install-recommends \
    ros-jazzy-rosbridge-server \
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

CMD ["ros2", "launch", "kairos_nodes", "kairos.launch.py"]

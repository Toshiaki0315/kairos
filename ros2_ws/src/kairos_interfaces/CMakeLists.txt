cmake_minimum_required(VERSION 3.8)
project(kairos_interfaces)

find_package(ament_cmake REQUIRED)
find_package(rosidl_default_generators REQUIRED)

rosidl_generate_interfaces(${PROJECT_NAME}
  "msg/GraphNode.msg"
  "msg/GraphTopic.msg"
  "msg/GraphService.msg"
  "srv/AddDevice.srv"
  "srv/RemoveDevice.srv"
  "srv/ListDevices.srv"
  "srv/GetGraph.srv"
  "action/MoveServo.action"
)

ament_package()
